// Node-only benchmark oracle. One implementation for the fixture driver,
// legacy test Host and TS test Host before another native operation starts.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const hash=value=>createHash('sha256').update(value).digest('hex');
function verifyImportedPairGeometry(actual,expected){
  const sorted=[...actual].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  assert.equal(sorted.length,expected.length,'Wrong named geometry count');
  for(let i=0;i<expected.length;i++){
    const want=expected[i],got=sorted[i];
    assert.equal(got.path,want.path);assert.equal(got.kind,want.kind);assert.equal(got.coordinates.length,want.coordinates.length);
    got.coordinates.forEach((value,j)=>assert(Number.isFinite(value)&&Math.abs(value-want.coordinates[j])<1e-7,`Wrong geometry ${want.path} coordinate ${j}`));
  }
  return hash(JSON.stringify(expected));
}
function readPairedSourceOracle(path,sha256){
  const bytes=readFileSync(path);assert.equal(hash(bytes),sha256,'Paired Source oracle bytes changed');
  const oracle=JSON.parse(bytes.toString('utf8'));
  assert.equal(oracle.before.length,1024);assert.equal(oracle.after.length,1024);
  return oracle;
}
module.exports={verifyImportedPairGeometry,readPairedSourceOracle};
