/* VADER sentiment (Hutto & Gilbert 2014), compact JS port of the reference vaderSentiment rules. MIT. */
const VADER=(LEX=>{
 const BI=0.293,BD=-0.293,CI=0.733,NS=-0.74;
 const NEG=new Set("aint arent cannot cant couldnt darent didnt doesnt ain't aren't can't couldn't daren't didn't doesn't dont hadnt hasnt havent isnt mightnt mustnt neither don't hadn't hasn't haven't isn't mightn't mustn't neednt needn't never none nope nor not nothing nowhere oughtnt shant shouldnt uhuh wasnt werent oughtn't shan't shouldn't uh-uh wasn't weren't without wont wouldnt won't wouldn't rarely seldom despite".split(' '));
 const UP="absolutely amazingly awfully completely considerable considerably decidedly deeply effing enormous enormously entirely especially exceptional exceptionally extreme extremely fabulously flipping flippin frackin fracking fricking frickin frigging friggin fully fuckin fucking fuggin fugging greatly hella highly hugely incredible incredibly intensely major majorly more most particularly purely quite really remarkably so substantially thoroughly total totally tremendous tremendously uber unbelievably unusually utter utterly very".split(' ');
 const DOWN="almost barely hardly kinda kindof kind-of less little marginal marginally occasional occasionally partly scarce scarcely slight slightly somewhat sorta sortof sort-of".split(' ');
 const BOOST={};UP.forEach(w=>BOOST[w]=BI);DOWN.forEach(w=>BOOST[w]=BD);
 const SPECIAL={"the shit":3,"the bomb":3,"bad ass":1.5,"badass":1.5,"bus stop":0,"yeah right":-2,"kiss of death":-1.5,"to die for":3,"beating heart":3.5};
 const isUpper=w=>w===w.toUpperCase()&&w!==w.toLowerCase();
 const negated=ws=>ws.some(w=>{w=w.toLowerCase();return NEG.has(w)||w.includes("n't")});
 const norm=(s,a=15)=>Math.max(-1,Math.min(1,s/Math.sqrt(s*s+a)));
 const strip=w=>{const s=w.replace(/^[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]+|[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]+$/g,'');return s.length<=2?w:s};
 const tokens=t=>t.split(/\s+/).filter(Boolean).map(strip).filter(w=>w.length>1);
 function scalar(word,val,capDiff){let s=0;const wl=word.toLowerCase();if(wl in BOOST){s=BOOST[wl];if(val<0)s*=-1;if(isUpper(word)&&capDiff)s+=val>0?CI:-CI}return s}
 function score(text){
  const ws=tokens(text),wl=ws.map(w=>w.toLowerCase()),caps=ws.filter(isUpper).length,capDiff=caps>0&&caps<ws.length;
  const sent=[],why=[];
  for(let i=0;i<ws.length;i++){const w=ws[i],l=wl[i];
   if(l in BOOST){sent.push(0);continue}
   if(i<ws.length-1&&l==='kind'&&wl[i+1]==='of'){sent.push(0);continue}
   let v=0;
   if(l in LEX){v=LEX[l];
    if(l==='no'&&i!==ws.length-1&&wl[i+1] in LEX)v=0;
    if((i>0&&wl[i-1]==='no')||(i>1&&wl[i-2]==='no')||(i>2&&wl[i-3]==='no'&&['or','nor'].includes(wl[i-1])))v=LEX[l]*NS;
    if(isUpper(w)&&capDiff)v+=v>0?CI:-CI;
    for(let s=0;s<3;s++){if(i>s&&!((wl[i-(s+1)]) in LEX)){let k=scalar(ws[i-(s+1)],v,capDiff);if(s===1&&k)k*=.95;if(s===2&&k)k*=.9;v+=k;
      // negation check
      if(s===0){if(negated([wl[i-1]]))v*=NS}
      if(s===1){if(wl[i-2]==='never'&&['so','this'].includes(wl[i-1]))v*=1.25;else if(wl[i-2]==='without'&&wl[i-1]==='doubt'){}else if(negated([wl[i-2]]))v*=NS}
      if(s===2){if(wl[i-3]==='never'&&(['so','this'].includes(wl[i-2])||['so','this'].includes(wl[i-1])))v*=1.25;else if(wl[i-3]==='without'&&(wl[i-2]==='doubt'||wl[i-1]==='doubt')){}else if(negated([wl[i-3]]))v*=NS}
    }}
    // special idioms
    for(let a=Math.max(0,i-3);a<i;a++){const p=wl.slice(a,i+1).join(' ');if(p in SPECIAL)v=SPECIAL[p]}
    {const MB={'just enough':BD,'kind of':BD,'sort of':BD};const g=[i>0&&wl[i-1]+' '+l,i>1&&wl[i-2]+' '+wl[i-1]+' '+l,i>1&&wl[i-2]+' '+wl[i-1]];for(const n of g)if(n&&n in MB)v+=MB[n]}
    // "least"
    if(i>1&&!(wl[i-1] in LEX)&&wl[i-1]==='least'){if(wl[i-2]!=='at'&&wl[i-2]!=='very')v*=NS}else if(i>0&&!(wl[i-1] in LEX)&&wl[i-1]==='least')v*=NS;
    if(v)why.push([w,+v.toFixed(2)]);
   }
   sent.push(v)}
  // but-rule
  const bi=wl.indexOf('but');if(bi>=0)for(let i=0;i<sent.length;i++){if(i<bi)sent[i]*=.5;else if(i>bi)sent[i]*=1.5}
  let sum=sent.reduce((a,b)=>a+b,0);
  if(sent.length){const ex=Math.min((text.match(/!/g)||[]).length,4)*.292,qm=(text.match(/\?/g)||[]).length,q=qm>1?(qm<=3?qm*.18:.96):0,amp=ex+q;
   if(sum>0)sum+=amp;else if(sum<0)sum-=amp}
  const c=sent.length?norm(sum):0;return{compound:+c.toFixed(4),why}}
 return{score};
});
if(typeof module!=='undefined')module.exports=VADER;
