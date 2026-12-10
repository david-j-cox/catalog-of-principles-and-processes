"""Descriptor-relative catalog lock operations serialized by a persistent flock.

The guard inode is never removed: removing an advisory lock file would let two
processes lock different inodes at the same pathname. All cooperating writers,
including acquisition and watchdog reaping, use this protocol. Old owner files
need no invented nonce: their exact bytes and inode are bound by the snapshot.
"""
import datetime
import errno
import fcntl
import hashlib
import json
import os
import stat
import sys
import time
import uuid


def require(value, message):
    if not value:
        raise RuntimeError(message)


def identity(info):
    return {"dev": info.st_dev, "ino": info.st_ino}


def open_directory(name, parent=None):
    return os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)


def entries(fd):
    return sorted(os.listdir(fd))


def read_lock(base, name, kind):
    directory = open_directory(name, base)
    try:
        require(entries(directory) == ["owner.json"], "Unexpected lock contents")
        fd = os.open("owner.json", os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
        try:
            before = os.fstat(fd)
            require(stat.S_ISREG(before.st_mode) and before.st_nlink == 1, "Owner must be a regular unlinked-to file")
            with os.fdopen(os.dup(fd), "rb") as source:
                raw = source.read()
            after = os.fstat(fd)
            require((before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns, before.st_ctime_ns) ==
                    (after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns, after.st_ctime_ns), "Owner changed while reading")
            require(identity(os.stat("owner.json", dir_fd=directory, follow_symlinks=False)) == identity(after), "Owner incarnation changed")
            require(identity(os.stat(name, dir_fd=base, follow_symlinks=False)) == identity(os.fstat(directory)), "Lock directory incarnation changed")
            require(entries(directory) == ["owner.json"], "Lock contents changed")
            owner = json.loads(raw)
            require(isinstance(owner, dict), "Invalid lock owner")
            require(kind != "executor" or isinstance(owner.get("process_groups"), list), "Invalid executor groups")
            snapshot = {"directory": identity(os.fstat(directory)), "owner_file": identity(after),
                        "owner_sha256": hashlib.sha256(raw).hexdigest()}
            return {"owner": owner, "snapshot": snapshot}
        finally:
            os.close(fd)
    finally:
        os.close(directory)


def check_expected(base, name, kind, expected):
    require(isinstance(expected, dict), "Missing secure ownership snapshot")
    current = read_lock(base, name, kind)
    require(current["snapshot"] == expected, "Lock ownership changed")
    return current


def pid_probe(pid, group=False):
    if type(pid) is not int or pid < 1:
        return None
    try:
        os.kill(-pid if group else pid, 0)
        return True
    except OSError as error:
        return False if error.errno == errno.ESRCH else None


def stale_proof(owner, kind):
    pending = owner.get("pending_process_groups", [])
    require(isinstance(pending, list) and not pending, "Unregistered process group fence requires inspection")
    parent = pid_probe(owner.get("pid"))
    groups = [{"process_group_pid": group.get("process_group_pid") if isinstance(group, dict) else None,
               "exited": None} for group in owner.get("process_groups", [])] if kind == "executor" else []
    for group in groups:
        alive = pid_probe(group["process_group_pid"], group=True)
        group["exited"] = None if alive is None else not alive
    require(parent is False and all(group["exited"] is True for group in groups), "Lock owner or group is alive or liveness unknown")
    return {"parent_alive": False, "groups": groups}


def write_existing(base, name, kind, expected, owner):
    check_expected(base, name, kind, expected)
    directory = open_directory(name, base)
    try:
        fd = os.open("owner.json", os.O_WRONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
        try:
            require(identity(os.fstat(fd)) == expected["owner_file"], "Owner incarnation changed")
            require(stat.S_ISREG(os.fstat(fd).st_mode) and os.fstat(fd).st_nlink == 1, "Invalid owner file")
            require(identity(os.fstat(directory)) == expected["directory"], "Directory incarnation changed")
            data = (json.dumps(owner, indent=2) + "\n").encode()
            os.ftruncate(fd, 0)
            with os.fdopen(os.dup(fd), "wb") as target:
                target.write(data)
                target.flush()
                os.fsync(target.fileno())
        finally:
            os.close(fd)
    finally:
        os.close(directory)
    return read_lock(base, name, kind)


def remove_exact(base, name, kind, expected, prove_stale=False):
    current = check_expected(base, name, kind, expected)
    directory = open_directory(name, base)
    try:
        require(identity(os.fstat(directory)) == expected["directory"], "Directory incarnation changed")
        # This fresh proof is under the same kernel guard as the mutations. No
        # preflight liveness result is trusted, including saved 'exited' flags.
        check_expected(base, name, kind, expected)
        if prove_stale:
            stale_proof(current["owner"], kind)
        os.unlink("owner.json", dir_fd=directory)
        os.rmdir(name, dir_fd=base)
    finally:
        os.close(directory)


def create(base, name, kind, owner):
    require(isinstance(owner.get("lock_token"), str) and owner["lock_token"], "New owner requires token")
    os.mkdir(name, mode=0o700, dir_fd=base)
    directory = open_directory(name, base)
    try:
        fd = os.open("owner.json", os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=directory)
        with os.fdopen(fd, "w") as target:
            json.dump(owner, target, indent=2)
            target.write("\n")
            target.flush()
            os.fsync(target.fileno())
    finally:
        os.close(directory)
    return read_lock(base, name, kind)


def recovery_receipt(base, payload):
    current = os.dup(base)
    try:
        for part in ["watchdog", "recoveries"]:
            try:
                os.mkdir(part, mode=0o700, dir_fd=current)
            except FileExistsError:
                pass
            next_fd = open_directory(part, current)
            os.close(current)
            current = next_fd
        filename = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%S") + "-" + str(uuid.uuid4()) + ".json"
        fd = os.open(filename, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=current)
        with os.fdopen(fd, "w") as target:
            json.dump(payload, target, indent=2)
            target.write("\n")
        return os.path.join("watchdog", "recoveries", filename)
    finally:
        os.close(current)


def acquire_guard(base, name, shared=False, create_guard=True):
    guard_name = "." + name + ".guard"
    flags = (os.O_RDONLY if shared else os.O_RDWR) | os.O_NOFOLLOW | os.O_NONBLOCK
    if create_guard:
        flags |= os.O_CREAT
    guard = os.open(guard_name, flags, 0o600, dir_fd=base)
    try:
        info = os.fstat(guard)
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1, "Invalid mutation guard")
        deadline = time.monotonic() + 2
        while True:
            try:
                fcntl.flock(guard, (fcntl.LOCK_SH if shared else fcntl.LOCK_EX) | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                require(time.monotonic() < deadline, "Mutation guard busy; defer")
                time.sleep(0.01)
        require(identity(os.stat(guard_name, dir_fd=base, follow_symlinks=False)) == identity(info), "Mutation guard incarnation changed")
        return guard
    except BaseException:
        os.close(guard)
        raise


def inspect(base, name, kind):
    try:
        return read_lock(base, name, kind)
    except FileNotFoundError:
        # Missing owner in a present directory is unsafe, not idle.
        try:
            os.stat(name, dir_fd=base, follow_symlinks=False)
        except FileNotFoundError:
            return {"idle": True}
        raise


def execute(request):
    kind = request["kind"]
    require(kind in ("executor", "watchdog"), "Invalid lock kind")
    name = kind + ".lock"
    base = open_directory(request["base"])
    guard = None
    try:
        action = request["action"]
        if action == "inspect":
            try:
                guard = acquire_guard(base, name, shared=True, create_guard=False)
            except FileNotFoundError:
                # Read legacy locks without creating any artifact. If the first
                # patched writer introduced its guard during this read, reread
                # under that guard instead of reporting a transient partial save.
                result, failure = None, None
                try:
                    result = inspect(base, name, kind)
                except Exception as error:
                    failure = error
                try:
                    guard = acquire_guard(base, name, shared=True, create_guard=False)
                except FileNotFoundError:
                    if failure is not None:
                        raise failure
                    return result
            return inspect(base, name, kind)
        guard = acquire_guard(base, name)
        if action == "create":
            return create(base, name, kind, request["owner"])
        if action == "acquire_watchdog":
            try:
                prior = read_lock(base, name, kind)
            except FileNotFoundError:
                # create() itself refuses an existing directory without owner.
                return create(base, name, kind, request["owner"])
            stale_proof(prior["owner"], kind)
            remove_exact(base, name, kind, prior["snapshot"], prove_stale=True)
            return create(base, name, kind, request["owner"])
        expected = request.get("snapshot")
        prior = check_expected(base, name, kind, expected)
        if action == "save":
            require(prior["owner"].get("lock_token") == request["owner"].get("lock_token") and
                    prior["owner"].get("pid") == request["owner"].get("pid") and
                    prior["owner"].get("started_at") == request["owner"].get("started_at"), "Owner identity changed")
            return write_existing(base, name, kind, expected, request["owner"])
        if action == "release":
            pending = prior["owner"].get("pending_process_groups", [])
            require(isinstance(pending, list) and not pending, "Unregistered process group fence requires inspection")
            remove_exact(base, name, kind, expected)
            return {"released": True}
        if action == "reap":
            proof = stale_proof(prior["owner"], kind)
            evidence = {"checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                "owner": prior["owner"], "snapshot": expected, **proof}
            prepared = recovery_receipt(base, {"action": "stale_executor_lock_recovery_prepared", **evidence})
            remove_exact(base, name, kind, expected, prove_stale=True)
            receipt = recovery_receipt(base, {"action": "removed_proved_stale_executor_lock", "prepared_receipt": prepared, **evidence})
            return {"receipt": receipt}
        raise RuntimeError("Unknown lock action")
    finally:
        if guard is not None:
            os.close(guard)
        os.close(base)


if __name__ == "__main__":
    try:
        print(json.dumps(execute(json.load(sys.stdin))))
    except Exception as error:
        print(json.dumps({"error": str(error)}))
        sys.exit(1)
