// Checks for scripts/aviation-cloud.mjs (METAR decoding in heights above
// sea level, TAF CB/TCU periods, running totals). Run: node tests/aviation-cloud.test.mjs
import * as A from "../scripts/aviation-cloud.mjs";
const ok=(c,m)=>{ if(!c){console.error("FAIL",m);process.exitCode=1;} else console.log("ok",m); };
// Yeovilton 21 m: BKN012 BKN036 BKN140
let o=A.observedBands("METAR EGDY 150120Z AUTO 22010KT 9999 BKN012/// BKN036/// BKN140/// 13/11 Q1021",21);
// 1200ft->366+21=387m low; 3600ft->1097+21=1118 low; 14000ft->4267+21 = 4288 mid
ok(Math.abs(o.low-100*(1-0.25*0.25))<1e-6 && Math.abs(o.mid-75)<1e-6, "yeovilton bands "+JSON.stringify(o));
// hilltop: Bristol 190 m, BKN095 -> 2896+190=3086 -> mid, not low
o=A.observedBands("METAR EGGD 151320Z 22011KT 9999 BKN095 12/11 Q1021",190);
ok(o.low===0 && o.mid===75, "height above sea level moves layer to mid "+JSON.stringify(o));
o=A.observedBands("METAR EGGD 151320Z 22011KT 9999 BKN095 12/11 Q1021",0);
ok(o.low===75, "same layer at sea-level airfield is low "+JSON.stringify(o));
ok(A.observedBands("METAR EGTE 151250Z 27008KT CAVOK 10/05 Q1020",30).low===0 && A.observedBands("METAR EGTE 151250Z 27008KT CAVOK 10/05 Q1020",30).mid===null, "CAVOK low 0 mid unknown");
ok(A.observedBands("METAR EGTE 151250Z 27008KT 0200 FG VV001 10/10 Q1020",30).low===100, "fog VV");
ok(A.observedBands("METAR EGTE 151250Z 27008KT 9999 SCT020 10/05 Q1020",30).mid===0, "manned, thin low -> mid seen clear");
ok(A.observedBands("METAR EGTE 151250Z 27008KT 9999 OVC008 10/05 Q1020",30).mid===null, "overcast low hides mid");
ok(A.observedBands("METAR EGTE 151250Z AUTO 27008KT 9999 SCT020/// 10/05 Q1020",30).mid===null, "auto can't vouch mid");
ok(A.observedBands("METAR EGTE 151250Z 27008KT 9999 FEW020CB SCT040 10/05 Q1020 TEMPO BKN010",30).low>0, "CB token + trend ignored");
const p=A.tafConvectivePeriods({fcsts:[{timeFrom:1,timeTo:2,clouds:[{cover:"BKN",base:2500,type:null}]},{timeFrom:3,timeTo:4,probability:30,fcstChange:"TEMPO",wxString:"TSRA",clouds:[{cover:"BKN",base:1200,type:"CB"}]},{timeFrom:5,timeTo:6,clouds:[{cover:"SCT",base:2000,type:"TCU"}]}]});
ok(p.length===2&&p[0].type==="CB"&&p[0].prob===30&&p[1].type==="TCU","taf periods "+JSON.stringify(p));
// learning
const st={icao:"EGDY",lat:51,lon:-2.6,elevM:21,learn:{low:{day:[[0,0],[0,0],[0,0],[0,0]],night:[[0,0],[0,0],[0,0],[0,0]]},mid:{day:[[0,0],[0,0],[0,0],[0,0]],night:[[0,0],[0,0],[0,0],[0,0]]},updatedAt:null},lastProcessed:0};
const t0=Date.UTC(2026,11,15,0,0); st.forecast={start:new Date(t0).toISOString(),low:Array(72).fill(40),mid:Array(72).fill(10),high:Array(72).fill(0)};
const mets=[]; for(let h=0;h<6;h++) mets.push({obsTime:(t0+h*3600e3+20*60e3)/1000, rawOb:"METAR EGDY 150020Z 22010KT 9999 OVC010 13/11 Q1021"});
A.processMetars(st,mets);
const cell=st.learn.low.night[1];
ok(Math.abs(cell[1]/cell[0]-60)<1e-9 && cell[0]>5.98, "learned +60 at night for 40% forecast "+JSON.stringify(cell));
ok(st.latest.low===100 && st.latest.fcLow===40, "latest kept");
A.processMetars(st,mets); ok(st.learn.low.night[1][0]<6.01, "no double counting");
ok(A.bucketFor(74.9)===2&&A.bucketFor(75)===3, "buckets");
