import copy
import json
import pathlib
import sys
import subprocess
import unittest
import uuid
import test_review as fixtures
from review import Review, digest
from prepare_online import prepare, sql, public_link, reject_local_pointers

ARTICLE='20000000-0000-0000-0000-000000000081'
USER='10000000-0000-0000-0000-000000000081'


class OnlineImportTests(unittest.TestCase):
    write=fixtures.ReviewTests.write
    row=fixtures.ReviewTests.row
    ingest=fixtures.ReviewTests.ingest
    tearDown=fixtures.ReviewTests.tearDown

    def setUp(self):
        fixtures.ReviewTests.setUp(self)
        self.records=[{'id':ARTICLE,'title':'Online coding fixture','authors':['Fixture author'],'year':2020,'journal':'JEAB','url':'https://example.org/paper','abstract':'Fixture abstract'}]
        self.write('data.json',self.records)
        self.write('evidence/index.json',{ARTICLE:{'tier':'full_text','text':'evidence/text/one.txt','source':'synthetic-fixture','sha256':__import__('hashlib').sha256((self.root/'evidence/text/one.txt').read_bytes()).hexdigest()}})
        self.review=Review(self.root)
        self.jobs=[]
        for stage in ('A','B'):
            info=self.review.packet(stage,ids=[ARTICLE])
            packet=json.loads(pathlib.Path(info['packet']).read_text())
            row=self.row(packet,reviewer='synthetic-fixture-'+stage)
            self.ingest(info,row)
            self.write(f"evidence/dual-review/executions/{info['assignment_id']}/receipt.json",{'reviewer_id':row['reviewer_id'],'thread_ids':['synthetic-thread-'+stage],'status':'complete'})
            self.jobs.append(info)
        self.plan={'schema_version':1,'articles':[{'uuid':ARTICLE,'article_version':1,'user_ids':[USER]}]}

    def test_links_only_original_identity_hash_and_rollback_default(self):
        manifest=prepare(self.plan,self.root)
        item=manifest['items'][0]
        self.assertNotIn('text',item['source'])
        self.assertFalse(item['source']['redistribution']['allowed'])
        self.assertEqual(item['binding_key'],digest(json.loads(item['binding_bytes'])))
        for ai in item['assessments']:
            self.assertEqual(ai['review_hash'],digest(json.loads(ai['review_bytes'])))
            self.assertEqual(ai['reviewer_id'],json.loads(ai['review_bytes'])['reviewer_id'])
        encoded=sql(manifest)
        self.assertTrue(encoded.endswith('rollback;\n'))
        self.assertNotIn('Successive approximations',encoded)
        self.assertNotIn(str(self.root),encoded)
        self.assertTrue(sql(manifest,'commit').endswith('commit;\n'))

    def test_cli_writes_private_exclusive_rollback_artifact_and_refuses_release_assets(self):
        plan=self.root/'plan.json';plan.write_text(json.dumps(self.plan));out=self.root/'private-import.sql'
        script=pathlib.Path(__file__).with_name('prepare_online.py')
        command=['python3',str(script),'--root',str(self.root),'--plan',str(plan),'--out',str(out)]
        result=subprocess.run(command,text=True,capture_output=True,check=True)
        self.assertFalse(json.loads(result.stdout)['executed']);self.assertTrue(out.read_text().endswith('rollback;\n'))
        self.assertEqual(out.stat().st_mode&0o777,0o600);saved=out.read_bytes()
        self.assertNotEqual(subprocess.run(command,text=True,capture_output=True).returncode,0);self.assertEqual(out.read_bytes(),saved)
        result=subprocess.run(command[:-1]+[str(self.root/'dist'/'private.sql')],text=True,capture_output=True)
        self.assertNotEqual(result.returncode,0);self.assertIn('release assets',result.stderr)
        self.assertFalse((self.root/'dist'/'private.sql').exists())

    def test_redistribution_requires_exact_source_hash_and_permission(self):
        self.plan['articles'][0]['redistribution']={'allowed':True,'license':'Explicit fixture permission','evidence_hash':'wrong'}
        with self.assertRaisesRegex(ValueError,'Redistribution requires'):
            prepare(self.plan,self.root)
        self.plan['articles'][0]['redistribution']['evidence_hash']=self.review.source(ARTICLE)['evidence_hash']
        item=prepare(self.plan,self.root)['items'][0]
        self.assertEqual(item['source']['text'],self.review.source(ARTICLE)['evidence'])
        self.assertGreater(len(item['source']['text']),80000)

    def test_no_inferred_users_versions_or_duplicate_assignments(self):
        for change in [{'article_version':True},{'user_ids':['a name']},{'user_ids':[USER,USER]}]:
            plan=copy.deepcopy(self.plan);plan['articles'][0].update(change)
            with self.assertRaises(ValueError):prepare(plan,self.root)
        plan=copy.deepcopy(self.plan);plan['articles'].append(plan['articles'][0])
        with self.assertRaisesRegex(ValueError,'duplicate'):prepare(plan,self.root)

    def test_missing_receipt_stale_source_and_tampered_method_fail(self):
        receipt=self.root/f"evidence/dual-review/executions/{self.jobs[0]['assignment_id']}/receipt.json"
        saved=receipt.read_text();receipt.unlink()
        with self.assertRaisesRegex(ValueError,'Actual successful'):prepare(self.plan,self.root)
        receipt.write_text(saved)
        path=pathlib.Path(self.jobs[0]['packet']);packet=json.loads(path.read_text());packet['protocol']='Changed protocol'
        path.write_text(json.dumps(packet));(path.parent/'packet-seal.json').write_text(json.dumps({'sha256':digest(packet)}))
        with self.assertRaisesRegex(ValueError,'scientific method'):prepare(self.plan,self.root)

    def test_original_local_filesystem_pointers_are_rejected_not_redacted(self):
        for pointer in ['/Users/person/article.pdf','See /private/tmp/source.txt','/home/reviewer/paper','file:///paper.pdf',r'C:\papers\article.pdf',r'\\server\private\paper.pdf']:
            with self.assertRaisesRegex(ValueError,'local filesystem pointer'):
                reject_local_pointers({'labels':[{'support':pointer}]})
        reject_local_pointers({'locator':'https://example.org/home/paper','support':'Methods, p. 12; 20/30 trials'})
        file=next((self.review.runtime/'reviews'/'A').glob('*.json'))
        artifact=json.loads(file.read_text());artifact['review']['inspected_coverage']='Read /Users/someone/private.pdf'
        artifact['review_hash']=digest(artifact['review']);file.unlink()
        (file.parent/f"{ARTICLE}-{artifact['review_hash'][:16]}.json").write_text(json.dumps(artifact))
        with self.assertRaisesRegex(ValueError,'local filesystem pointer'):prepare(self.plan,self.root)

    def test_primary_links_reject_credentials_and_local_hosts(self):
        for url in ['http://127.0.0.1/paper','http://[::1]/paper','https://user:secret@example.org/a','file:///tmp/paper','https://localhost/a','http://10.0.0.1/paper']:
            with self.assertRaises(ValueError,msg=url):public_link(url)
        self.assertIsNone(public_link(''))
        self.assertEqual(public_link('https://journal.example/paper'),'https://journal.example/paper')


def unlinked_database_fixture(directory):
    fixture=OnlineImportTests();fixture.setUp()
    try:
        out=pathlib.Path(directory);aid='20000000-0000-0000-0000-000000000082'
        records=[{'id':aid,'title':'Unlinked synthetic fixture','authors':[],'year':2020,'journal':'JEAB','url':'','abstract':''}]
        fixture.write('data.json',records);file=fixture.root/'evidence/text/unlinked.txt';file.write_text('')
        fixture.write('evidence/index.json',{aid:{'tier':'title_only','text':'evidence/text/unlinked.txt','source':'catalog','sha256':__import__('hashlib').sha256(b'').hexdigest()}})
        fixture.review=Review(fixture.root,integrity=True)
        for stage in ('A','B'):
            info=fixture.review.packet(stage,ids=[aid]);packet=json.loads(pathlib.Path(info['packet']).read_text())
            row=fixture.row(packet,reviewer='synthetic-unlinked-'+stage)
            row.update(labels=[],candidates=[],article_kind='undetermined',disposition='insufficient_source',gaps=['No source link available'],inspected_coverage='Citation metadata only; no source accessed',empty_reasons={k:'No source access' for k in ('processes','principles','other_tags')})
            fixture.ingest(info,row)
            fixture.write(f"evidence/dual-review/executions/{info['assignment_id']}/receipt.json",{'reviewer_id':row['reviewer_id'],'thread_ids':['synthetic-unlinked-thread-'+stage],'status':'complete'})
        plan={'schema_version':1,'articles':[{'uuid':aid,'article_version':1,'user_ids':[USER]}]}
        manifest=prepare(plan,fixture.root)
        encoded=json.dumps(records).encode().hex()
        (out/'unlinked-seed.sql').write_text("select catalog_private.seed_catalog(convert_from(decode('"+encoded+"','hex'),'UTF8')::jsonb);\n")
        (out/'unlinked-import.sql').write_text(sql(manifest,'commit'))
    finally:fixture.tearDown()


def database_fixture(directory):
    fixture=OnlineImportTests();fixture.setUp()
    try:
        out=pathlib.Path(directory);manifest=prepare(fixture.plan,fixture.root)
        records=json.dumps(fixture.records).encode().hex()
        (out/'seed.sql').write_text("insert into auth.users(id,email) values ('"+USER+"','fixture@example.org'),('10000000-0000-0000-0000-000000000082','other@example.org');\ninsert into auth.users(id,is_anonymous) values ('10000000-0000-0000-0000-000000000083',true);\nselect catalog_private.seed_catalog(convert_from(decode('"+records+"','hex'),'UTF8')::jsonb);\n")
        (out/'import.sql').write_text(sql(manifest,'commit'))
        # Owner-only raw fixture is used by transaction/conflict tests.
        (out/'manifest.json').write_text(json.dumps(manifest))
        old_key=manifest['items'][0]['binding_key']
        (fixture.root/'evidence/text/one.txt').write_text('Methods and results: different synthetic source version.')
        index=json.loads((fixture.root/'evidence/index.json').read_text());index[ARTICLE]['sha256']=__import__('hashlib').sha256((fixture.root/'evidence/text/one.txt').read_bytes()).hexdigest();fixture.write('evidence/index.json',index)
        fixture.review=Review(fixture.root)
        for stage in ('A','B'):
            job=fixture.review.packet(stage,ids=[ARTICLE])
            packet=json.loads(pathlib.Path(job['packet']).read_text())
            row=fixture.row(packet,reviewer='synthetic-new-source-'+stage)
            fixture.ingest(job,row)
            fixture.write(f"evidence/dual-review/executions/{job['assignment_id']}/receipt.json",{'reviewer_id':row['reviewer_id'],'thread_ids':['synthetic-new-thread-'+stage],'status':'complete'})
        fixture.plan['articles'][0]['expected_current']=old_key
        changed=prepare(fixture.plan,fixture.root)
        (out/'changed-manifest.json').write_text(json.dumps(changed))
        atomic=copy.deepcopy(changed)
        missing=copy.deepcopy(atomic['items'][0])
        missing['article_id']='20000000-0000-0000-0000-000000000099'
        bound=json.loads(missing['binding_bytes']);bound['uuid']=missing['article_id']
        missing['binding_bytes']=json.dumps(bound,sort_keys=True,separators=(',',':'))
        missing['binding_key']=digest(bound);missing['citation']['id']=missing['article_id']
        atomic['items'].append(missing)
        encoded=json.dumps(atomic).encode().hex()
        (out/'atomic.sql').write_text("do $test$declare before_key text;begin select binding_key into before_key from catalog_private.coding_items where current;begin perform catalog_private.import_coding(convert_from(decode('"+encoded+"','hex'),'UTF8'));raise exception 'Expected mid-batch failure';exception when serialization_failure then null;end;if (select count(*) from catalog_private.coding_items)<>1 or (select binding_key from catalog_private.coding_items where current)<>before_key then raise exception 'Failed batch leaked source/task mutations';end if;raise notice 'PASS: later import failure rolls back earlier source supersession atomically';end $test$;\n")
    finally:fixture.tearDown()
    unlinked_database_fixture(directory)


if __name__=='__main__':
    if len(sys.argv)==3 and sys.argv[1]=='--database-fixture':database_fixture(sys.argv[2])
    else:unittest.main()
