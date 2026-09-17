# Supplementary Material S1

## Connecting and Contributing to the Behavioral Process Catalog

This guide accompanies *An Open Community Catalog of Behavioral Processes and Principles*. It describes the interface illustrated in the report. Catalog and repository access information is supplied separately during double-anonymized review.

## Browse Without an Account

Open the catalog in a current web browser. The Map of Articles is the initial view. Move the pointer over the grid and scroll to change magnification; click and hold while dragging to move through the grid. Select a square to inspect its article record. Each column represents a year; records occupy separate positions within that year. A square's color reports coding or review status, not the quality or strength of the article's findings.

For a targeted search, select Catalog Database and enter a title, author, process, principle, or other relevant text in the search box. Use the journal, year, volume, issue, process, principle, and review filters to narrow the table. The map summarizes the catalog as a whole; the table filters do not filter the map. Export CSV downloads the filtered table records, not just the current page of results. Reading and exporting do not require a GitHub account.

## Create an Account and Connect

1. If needed, create an account at https://github.com/signup and complete GitHub's account and email-verification steps. Otherwise, sign in to your existing GitHub account. The catalog does not maintain a separate user account or password.

2. In an article popup, select Connect to verify, then Create token. Alternatively, use Create a GitHub token in the catalog's GitHub connection panel. The current implementation links to creation of a personal access token (classic) requesting the public_repo scope. Give the token a descriptive name and a short expiration suitable for the work. Do not add private-repository or administrative permissions for this workflow.

3. Review the permissions before generating the token. The public_repo scope is broader than access to this catalog alone: it can authorize operations on public repositories accessible to your account. Treat the token as a password, and use only a trusted catalog deployment on a trusted device. GitHub documents token capabilities, limitations, expiration, and revocation in its token-management guidance (GitHub, n.d.).

4. Return to the catalog, enter the token in the password field, and select Connect in the popup or Connect GitHub in the connection panel. Successful connection identifies the GitHub account. Signing in at github.com alone does not connect the catalog. The token is retained in the browser's local storage; it is not a single-use credential. Never put it in a contribution, screenshot, email, or public issue.

5. When finished, select Disconnect in the catalog's GitHub connection panel to clear the locally stored token and username. Revoke the token through GitHub settings when it is no longer needed, or immediately if it may have been exposed. Disconnecting from the catalog does not revoke the token at GitHub.

## Inspect and Edit an Existing Record

Open a record from the map, follow its title link to the source, and compare the metadata and classifications with the article. Treat the Abstract field as potentially containing a stored summary rather than the publisher's verbatim abstract. Check the source before using the text as evidence. Do not verify a record solely because an AI pass or another contributor supplied a label.

For the illustrative Bijou (1958) record, examine the fixed-interval arrangements and the transition to extinction before accepting the provisional labels. Identify the operations supporting each process label and the evidence supporting any principle label. This is a demonstration of a review workflow, not a directive to endorse the existing classification.

After connecting, select Edit Here. The form allows changes to the title, authors, source URL, publication information, Processes, Principles, and Abstract fields. Separate multiple labels with commas, for example, Extinction, Schedule: Fixed Interval. Prefer existing labels when they accurately describe the source. If the vocabulary itself needs changing, explain the proposed distinction in a repository issue rather than silently treating a new term as established consensus. Cancel closes the edit form without submitting it.

Select Submit Contribution to propose an edit. The application prepares a GitHub pull request, including a fork and branch when needed, and displays a link to the proposal. Open that link and add a concise rationale: what changed, the source pages or sections supporting the change, whether the full text was examined, and any remaining uncertainty. The form does not have a dedicated rationale field; add this explanation to the pull-request description or comments. Corrections become part of the shared catalog only after a maintainer merges them.

If no correction is needed, select Verify only after checking the record against the source. Verification submits a separate signoff proposal; it does not replace a methodological evaluation of the article or imply endorsement of every theoretical claim it makes. If the same account has already signed off, or the review threshold has been reached, the interface may disable verification. A record can still require correction. Because signoffs are not automatically reset when fields change, describe any substantive correction and request fresh review in the pull request.

## Follow Up and Protect the Record

Use the proposal link to monitor discussion, answer maintainer questions, and check whether the pull request was merged. A success message means the proposal was submitted, not that the public data have changed. Reload after a merge to retrieve the updated catalog. Consult My Submissions and Contributors for attribution recorded in the shared data.

If submission fails, check the connection and token expiration first. Inspect GitHub for an existing proposal before retrying, especially after a timeout. If the application cannot locate an article, it may open a GitHub issue instead; review and submit that issue with the article DOI or title, the proposed correction, and supporting source locations. Do not post credentials or upload a paywalled article without permission. If the source cannot be inspected, state that limitation and leave the record unverified.

## References

Bijou, S. W. (1958). Operant extinction after fixed-interval schedules with young children. *Journal of the Experimental Analysis of Behavior, 1*(1), 25–29. https://doi.org/10.1901/jeab.1958.1-25

GitHub. (n.d.). *Managing your personal access tokens*. GitHub Docs. Retrieved September 12, 2026, from https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens
