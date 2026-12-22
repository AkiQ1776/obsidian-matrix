// Makes the bundled call page light: H264 instead of VP8 (graphics chips encode H264, few encode
// VP8), one smaller camera copy instead of two, and a single copy of the screen share.
// The "Compatible call video" switch (localStorage obs-compat-video) brings VP8 back.
// It also asks again when the call server lookup fails, then uses the last address that worked
// (saved by AutoDiscovery.tsx), instead of giving up with "server is not configured".
// Usage: node scripts/tune-call.js <web folder>   (run by build.sh; safe to run twice)
const fs = require('fs');
const path = require('path');
const dir = path.join(process.argv[2], 'public/element-call/assets');
const LOOKUP = 'async d=>{let k=`org.matrix.msc4143.rtc_foci`,r=await Ek.getRawClientConfig(d);' +
  'for(let i=0;i<2&&!r[k];i++){await new Promise(e=>setTimeout(e,1e3));' +
  'try{let e=await fetch(`https://${d}/.well-known/matrix/client`,{cache:`no-store`,signal:AbortSignal.timeout(5e3)});if(e.status===404)return r;if(e.ok)r=await e.json()}catch{}}' +
  'if(!r[k])try{r=JSON.parse(localStorage.getItem(`obs-discovery:${d}`))??r}catch{}return r}';
const EDITS = [
  [/videoSimulcastLayers:\[(\w+)\.h180,\1\.h360\],screenShareEncoding:/, 'videoSimulcastLayers:[$1.h360],screenShareSimulcastLayers:[],screenShareEncoding:'],
  [/stopMicTrackOnMute:!1,videoCodec:`vp8`/, 'stopMicTrackOnMute:!1,videoCodec:localStorage.getItem(`obs-compat-video`)?`vp8`:`h264`'],
  [/wellKnownFetcher:(\w+)\.getRawClientConfig\.bind\(\1\)/, (_, cls) => 'wellKnownFetcher:' + LOOKUP.replace('Ek.', () => cls + '.')],
];
let done = false;
for (const f of fs.readdirSync(dir).filter(f => /^index-.*\.js$/.test(f))) {
  const file = path.join(dir, f);
  let s = fs.readFileSync(file, 'utf8');
  if (s.includes('screenShareSimulcastLayers:[],') && s.includes('obs-compat-video') && s.includes('obs-discovery:')) { done = true; continue; }
  if (!EDITS.every(([re]) => re.test(s))) continue;
  for (const [re, to] of EDITS) s = s.replace(re, to);
  fs.writeFileSync(file, s);
  done = true;
}
if (!done) { console.error('tune-call: call settings not found, the call page has changed'); process.exit(1); }
console.log('Call page tuned: H264, fewer copies, call server retry');
