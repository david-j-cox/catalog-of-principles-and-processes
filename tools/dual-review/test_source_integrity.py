import copy
import hashlib
import json
import pathlib
import subprocess
import unittest
import test_review as fixtures
from review import Review, digest
from source_integrity import SourceIntegrityError, requested_identity, prepare_legacy_baseline, fingerprint


class SourceIntegrityTests(unittest.TestCase):
    write=fixtures.ReviewTests.write
    row=fixtures.ReviewTests.row
    ingest=fixtures.ReviewTests.ingest
    tearDown=fixtures.ReviewTests.tearDown

    def setUp(self):
        fixtures.ReviewTests.setUp(self)
        self.file=self.root/'evidence/text/one.txt'
        self.index=json.loads((self.root/'evidence/index.json').read_text())
        self.index['article-one']['sha256']=hashlib.sha256(self.file.read_bytes()).hexdigest()
        self.write('evidence/index.json',self.index)
        self.review=Review(self.root,integrity=True)

    def modern(self,new_seal=False):
        article=self.records[0];item=self.index['article-one']
        item.update(source='pubmed',acquisition_receipt='evidence/receipt.json',source_url='https://pubmed.ncbi.nlm.nih.gov/123/')
        identity=requested_identity(article,{})
        if new_seal:item['identity_hash']=fingerprint(identity)
        receipt={'uuid':'article-one','provider':'pubmed','requested_identity':identity,'new_index_entry':copy.deepcopy(item),'promotion_prepared':True,
                 'evidence':{'sources':[{'evidence_basis':'full_text','text':self.file.read_text(),'content_hash':item['sha256'],'identity':{'verified':True},'url':item['source_url'],'truncated':False}]}}
        self.write('evidence/index.json',self.index);self.write('evidence/receipt.json',receipt)
        self.review=Review(self.root,integrity=True)
        return receipt

    def test_existing_valid_hashes_and_legacy_tiers_are_unchanged_and_explicit(self):
        old=Review(self.root,integrity=False).source('article-one')
        self.assertEqual(old,self.review.source('article-one'))
        state=self.review.state();self.assertTrue(state['source_integrity_enabled'])
        self.assertEqual(state['source_integrity_holds'],[])
        self.assertEqual(state['legacy_verified_without_modern_receipt'],1)
        self.assertFalse(state['legacy_identity_continuity_enabled'])
        receipt=self.modern()
        self.assertEqual(Review(self.root,integrity=False).source('article-one'),self.review.source('article-one'))
        receipt.pop('provider');self.write('evidence/receipt.json',receipt)
        self.assertEqual(self.review.source('article-one')['evidence_tier'],'full_text')

    def test_byte_and_receipt_tampering_hold_without_repair_or_demotion(self):
        receipt=self.modern();original=self.file.read_bytes();index_bytes=(self.root/'evidence/index.json').read_bytes()
        self.file.write_bytes(original+b'Changed bytes')
        with self.assertRaisesRegex(SourceIntegrityError,'indexed_file_sha256_mismatch'):self.review.source('article-one')
        self.assertEqual((self.root/'evidence/index.json').read_bytes(),index_bytes)
        self.file.write_bytes(original)
        for mutate,reason in [(lambda r:r.update(uuid='other'),'uuid_mismatch'),(lambda r:r.update(requested_identity={'title':'Other'}),'identity_differs'),(lambda r:r['new_index_entry'].update(sha256='0'*64),'index_differs'),(lambda r:r['evidence']['sources'][0].update(text='Altered original'),'source_mismatch')]:
            changed=copy.deepcopy(receipt);mutate(changed);self.write('evidence/receipt.json',changed)
            with self.assertRaisesRegex(SourceIntegrityError,reason):self.review.source('article-one')
        self.write('evidence/receipt.json',receipt);self.file.unlink()
        with self.assertRaisesRegex(SourceIntegrityError,'indexed_file_missing'):self.review.source('article-one')

    def test_changed_identity_reopens_saved_ratings_and_queue_continues_other_uuids(self):
        self.modern();info=self.review.packet('A',ids=['article-one']);packet=json.loads(pathlib.Path(info['packet']).read_text())
        self.ingest(info,self.row(packet));artifact=next((self.review.runtime/'reviews'/'A').glob('*.json'));saved=artifact.read_bytes()
        self.write('evidence/ids.json',{'article-one':{'pmid':456,'pmcid':'PMC456'}})
        current=Review(self.root,integrity=True);state=current.state()
        self.assertEqual(state['completed_A'],0)
        self.assertEqual(state['source_integrity_holds'],[{'uuid':'article-one','reason':'current_identity_differs_from_acquisition'}])
        pair=current.next_pair(size=2)
        self.assertEqual(pair['A']['uuids'],['article-two']);self.assertEqual(pair['B']['uuids'],['article-two'])
        self.assertEqual(pair['source_integrity_holds'],state['source_integrity_holds'])
        self.assertEqual(artifact.read_bytes(),saved)
        changed={**self.records[0],'title':'Different article','doi':'10.1234/different'}
        self.write('data.json',[changed,self.records[1]])
        with self.assertRaisesRegex(SourceIntegrityError,'identity_differs'):Review(self.root,integrity=True).source('article-one')

    def test_new_identity_seal_is_bound_even_if_recovered_source_text_is_identical(self):
        self.modern();old=self.review.source('article-one')['evidence_hash']
        self.modern(new_seal=True)
        self.assertNotEqual(self.review.source('article-one')['evidence_hash'],old)
        self.write('evidence/ids.json',{'article-one':{'pmid':'456'}})
        with self.assertRaisesRegex(SourceIntegrityError,'identity_hash_mismatch'):Review(self.root,integrity=True).source('article-one')

    def test_legacy_continuity_is_not_primary_verification_and_catches_later_identity_changes(self):
        baseline=prepare_legacy_baseline(self.root,self.review.records,self.index,{})
        self.assertEqual(baseline['purpose'],'legacy_continuity_not_primary_verification')
        self.assertEqual(self.review.source('article-one'),Review(self.root,integrity=True,legacy_baseline=baseline).source('article-one'))
        self.write('evidence/ids.json',{'article-one':{'pmid':'456'}})
        with self.assertRaisesRegex(SourceIntegrityError,'legacy_identity_differs'):Review(self.root,integrity=True,legacy_baseline=baseline).source('article-one')
        self.assertEqual(json.loads((self.root/'evidence/index.json').read_text())['article-one']['tier'],'full_text')

    def test_continuity_cli_is_private_exclusive_inactive_and_refuses_changed_previous_identity(self):
        script=pathlib.Path(__file__).with_name('prepare_source_continuity.py')
        output=self.root/'continuity.json'
        command=['python3',str(script),'--root',str(self.root),'--out',str(output)]
        result=subprocess.run(command,text=True,capture_output=True,check=True)
        self.assertFalse(json.loads(result.stdout)['activated'])
        self.assertFalse(json.loads(result.stdout)['primary_identity_verified'])
        self.assertEqual(output.stat().st_mode&0o777,0o600);saved=output.read_bytes()
        self.assertNotEqual(subprocess.run(command,text=True,capture_output=True).returncode,0)
        self.write('evidence/ids.json',{'article-one':{'pmid':'456'}})
        result=subprocess.run(['python3',str(script),'--root',str(self.root),'--out',str(self.root/'changed.json'),'--previous',str(output)],text=True,capture_output=True)
        self.assertNotEqual(result.returncode,0);self.assertIn('never re-attest',result.stderr)
        self.assertEqual(output.read_bytes(),saved);self.assertFalse((self.root/'changed.json').exists())

    def test_python_and_collector_identity_normalizers_agree_on_supported_inputs(self):
        cases=[{'title':'  A\ufeff title\n','doi':'HTTPS://DOI.ORG/10.1234/Foo','metadata':{'pmid':123,'pmcid':'pmc456'}},
               {'title':'Title','url':'https://pubmed.ncbi.nlm.nih.gov/123/'},
               {'title':'Title','url':'https://pmc.ncbi.nlm.nih.gov/articles/PMC123/'},
               {'title':'Title','url':'https://www.ncbi.nlm.nih.gov/pubmed/123'},
               {'title':'Title','doi':'10.1234/one','metadata':{'doi':'10.1234/two'}},
               {'title':'Title','metadata':{'pmid':True,'pmcid':123}},
               {'title':'Title','metadata':{'pmid':9007199254740992}},
               {'title':'Title','metadata':{'pmid':123.0}},
               {'title':'Title','url':'https://doi.org/10.1234%2Fhello'},
               {'title':'Title','url':'https://pubmed.ncbi.nlm.nih.gov/%zz/'}]
        script="import {requestedIdentity} from './tools/corpus/pubmed.mjs';let input='';for await(const x of process.stdin)input+=x;process.stdout.write(JSON.stringify(JSON.parse(input).map(requestedIdentity)));"
        output=subprocess.run(['node','--input-type=module','-e',script],input=json.dumps(cases),text=True,capture_output=True,check=True,cwd=pathlib.Path(__file__).resolve().parents[2])
        self.assertEqual([requested_identity(c) for c in cases],json.loads(output.stdout))


if __name__=='__main__':unittest.main()
