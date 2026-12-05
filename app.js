const API='https://tipsaudit.com/api/v1/predictions', SKOR='https://skorbot.live/api/v1/matches.json';
const OPENLIGA='https://api.openligadb.de';
const TENNIS_API='https://api.tipero.app/api/picks/';
const ESPN_ATP='https://site.api.espn.com/apis/site/v2/sports/tennis/atp/scoreboard';
const ESPN_WTA='https://site.api.espn.com/apis/site/v2/sports/tennis/wta/scoreboard';
const TZ='Europe/Vienna', MIN_MAIN=70, MIN_DC=50, MAX_DC=75, MAX=5, RISK_MIN_PROB=45, RISK_MAX_PROB=65, RISK_MIN_ODDS=1.70, RISK_MIN_EV=0.03, RISK_MAX=2;
const $=id=>document.getElementById(id);
function nowVienna(){return new Date(new Date().toLocaleString('en-US',{timeZone:TZ}))}
function dateKey(d){return new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'}).format(d)}
function parseDate(v){if(!v)return null;let d=new Date(v);return isNaN(d)?null:d}
function isUpcoming(v){let d=parseDate(v),n=new Date();return d&&dateKey(d)===dateKey(n)&&d>n}
function fmt(v){let d=parseDate(v);return d?new Intl.DateTimeFormat('de-AT',{timeZone:TZ,hour:'2-digit',minute:'2-digit'}).format(d):'—'}
function teamKey(s){return String(s||'').toLowerCase().replace(/\b(sv|fc|sc|vfb|club|afc)\b/g,'').replace(/[^a-z0-9]+/g,' ').trim()}
function key(x){return [dateKey(parseDate(x.kickoff)||new Date()),fmt(x.kickoff),teamKey(x.home),teamKey(x.away)].join('|')}
function norm(payload,diag){
 const arr=Array.isArray(payload)?payload:(Array.isArray(payload?.predictions)?payload.predictions:[]);
 const main=[],dc=[],risk=[];
 let upcoming=0,validProb=0,withValue=0,validSelection=0,belowThreshold=0,missingOdds=0,noPositiveEdge=0;
 const mainKeys=new Set();
 diag.push(`TipsAudit: ${arr.length} Rohdatensätze`);
 for(const x of arr){
  if(!x || !isUpcoming(x.kickoff_utc)) continue;
  upcoming++;
  const p=x.fair_probabilities||{},v=x.value||{};
  const probs={1:Number(p.home),X:Number(p.draw),2:Number(p.away)};
  const probSum=probs['1']+probs.X+probs['2'];
  const probsValid=['1','X','2'].every(k=>Number.isFinite(probs[k])&&probs[k]>=0&&probs[k]<=1)&&probSum>=0.95&&probSum<=1.05;
  if(probsValid) validProb++;
  const rawSel=String(v.selection??'').trim().toLowerCase();
  const sel=({home:'1',draw:'X',away:'2',x:'X','1':'1','2':'2'})[rawSel]||rawSel.toUpperCase();
  if(Object.keys(v).length) withValue++;
  let valueAdded=false;
  if(['1','X','2'].includes(sel)){
   validSelection++;
   const prob=probs[sel];
   const best=Number(v.best_soft_odds);
   if(!Number.isFinite(prob)||prob<MIN_MAIN/100){belowThreshold++;}
   else if(!Number.isFinite(best)||best<=1){missingOdds++;}
   else {
    const fairPrice=1/prob;
    const ev=best*prob-1;
    if(best<=fairPrice){noPositiveEdge++;}
    else {
     const tip={home:x.home,away:x.away,league:x.league||'Unbekannte Liga',kickoff:x.kickoff_utc,
      pick:({'1':'Heimsieg',X:'Unentschieden','2':'Auswärtssieg'})[sel],prob:prob*100,
      source:'TipsAudit · aktuelles Value-Signal',odds:best,ev};
     if(prob>=RISK_MIN_PROB/100 && prob<RISK_MAX_PROB/100 && best>=RISK_MIN_ODDS && ev>=RISK_MIN_EV){
      risk.push({...tip,source:'Risiko-Tipp · positives Value-Signal',modelInfo:`Erwartungswert (EV): +${(ev*100).toFixed(1)} %`});
     } else {
      main.push(tip);
      mainKeys.add([x.kickoff_utc,teamKey(x.home),teamKey(x.away)].join('|'));
     }
     valueAdded=true;
    }
   }
  }
  // Keine Ersatz-/Wahrscheinlichkeitsauswahl: 1X2 wird nur bei bestätigtem positivem Value-Signal angezeigt.
  if(probsValid){
   for(const [s,label,prob] of [['1X','Heim oder Unentschieden',probs[1]+probs.X],['X2','Unentschieden oder Auswärts',probs.X+probs[2]]])
    if(prob>=MIN_DC/100) dc.push({home:x.home,away:x.away,league:x.league||'Unbekannte Liga',kickoff:x.kickoff_utc,pick:s+' · '+label,prob:prob*100,source:'TipsAudit abgeleitet'});
  }
 }
 diag.push(`TipsAudit 1X2-Prüfung: heute & offen=${upcoming}; gültige Wahrscheinlichkeiten=${validProb}; Value-Blöcke=${withValue}; gültige Auswahlen=${validSelection}; unter ${MIN_MAIN} %=${belowThreshold}; Quote fehlt=${missingOdds}; kein positiver EV=${noPositiveEdge}`);
 const riskUnique=dedupe(risk).filter(x=>isUpcoming(x.kickoff)).sort((a,b)=>(b.ev||0)-(a.ev||0)||b.prob-a.prob).slice(0,RISK_MAX);
 diag.push(`Risiko-Tipps: ${riskUnique.length}/${RISK_MAX}; Wahrsch. ${RISK_MIN_PROB}–<${RISK_MAX_PROB} %; Quote ≥${RISK_MIN_ODDS.toFixed(2)}; EV ≥${(RISK_MIN_EV*100).toFixed(0)} %`);
 diag.push(`TipsAudit: ${main.length} echte 1X2-Value-Kandidaten, ${dc.length} X1/X2-Wahrscheinlichkeitskandidaten`);
 return {main,dc,risk:riskUnique};
}
// Kostenloses Zusatzmodell für Tor-Märkte. OpenLigaDB liefert Spielpläne und Resultate,
// aber keine Quoten. Daher werden nur Modellwahrscheinlichkeiten/fair odds angezeigt;
// ein bookmaker-seitiger EV kann ohne echte Marktquote nicht behauptet werden.
function poisson(lam,k){let v=Math.exp(-lam);for(let i=1;i<=k;i++)v*=lam/i;return v}
function goalMarkets(home,away,league,kickoff,lambdaHome,lambdaAway){
 const max=10,ph=Array.from({length:max+1},(_,i)=>poisson(lambdaHome,i)),pa=Array.from({length:max+1},(_,i)=>poisson(lambdaAway,i));
 let btts=0,over25=0,over35=0,homeScores=0,awayScores=0;
 for(let h=0;h<=max;h++)for(let a=0;a<=max;a++){let q=ph[h]*pa[a];if(h>0&&a>0)btts+=q;if(h+a>=3)over25+=q;if(h+a>=4)over35+=q;if(h>0)homeScores+=q;if(a>0)awayScores+=q;}
 const markets=[['Beide Teams treffen – Ja',btts],['Beide Teams treffen – Nein',1-btts],['Über 2,5 Tore',over25],['Unter 2,5 Tore',1-over25],['Über 3,5 Tore',over35],['Unter 3,5 Tore',1-over35],['Heimteam erzielt ein Tor – Ja',homeScores],['Auswärtsteam erzielt ein Tor – Ja',awayScores]];
 return markets.filter(([,p])=>p>=RISK_MIN_PROB/100&&p<RISK_MAX_PROB/100).map(([pick,p])=>({home,away,league,kickoff,pick,prob:p*100,fairOdds:1/p,source:'OpenLigaDB · Poisson-Tormodell',modelInfo:'Statistische Schätzung aus bisherigen Ligaergebnissen. Keine Live-Quote; EV nicht prüfbar.'}));
}
function fullTimeScore(m){
 const rs=Array.isArray(m.matchResults)?m.matchResults:[];
 const r=rs.find(x=>Number(x.resultTypeID)===2)||rs.find(x=>/end|full/i.test(String(x.resultName||'')))||rs.filter(x=>Number.isFinite(Number(x.pointsTeam1))&&Number.isFinite(Number(x.pointsTeam2))).slice(-1)[0];
 if(!r)return null;const h=Number(r.pointsTeam1),a=Number(r.pointsTeam2);return Number.isFinite(h)&&Number.isFinite(a)?[h,a]:null;
}
function teamStats(matches){
 const stats=new Map();let homeGoals=0,awayGoals=0,finished=0;
 const get=n=>{if(!stats.has(n))stats.set(n,{gf:0,ga:0,g:0});return stats.get(n)};
 for(const m of matches){const score=fullTimeScore(m);if(!score)continue;const h=m.team1?.teamName,a=m.team2?.teamName;if(!h||!a)continue;const hs=get(h),as=get(a);hs.gf+=score[0];hs.ga+=score[1];hs.g++;as.gf+=score[1];as.ga+=score[0];as.g++;homeGoals+=score[0];awayGoals+=score[1];finished++;}
 return {stats,homeAvg:finished?homeGoals/finished:1.35,awayAvg:finished?awayGoals/finished:1.15,finished};
}
async function openLigaMarkets(diag){
 const season=new Date().getFullYear();
 const res=await fetch(`${OPENLIGA}/getavailableleagues/${season}`,{headers:{Accept:'application/json'}});
 if(!res.ok)throw Error(`OpenLigaDB Ligen HTTP ${res.status}`);
 const leagues=await res.json();
 const wanted=/(bundesliga|2\. bundesliga|3\. liga|premier league|la liga|serie a|ligue 1|eredivisie|primeira liga|österreich|austrian bundesliga)/i;
 const selected=(Array.isArray(leagues)?leagues:[]).filter(l=>wanted.test(String(l.leagueName||''))).slice(0,10);
 diag.push(`OpenLigaDB: ${Array.isArray(leagues)?leagues.length:0} Ligen für Saison ${season}; ausgewählt=${selected.length}`);
 const out=[];
 for(const league of selected){
  try{
   const shortcut=league.leagueShortcut,ls=league.leagueSeason||season;
   const rr=await fetch(`${OPENLIGA}/getmatchdata/${encodeURIComponent(shortcut)}/${encodeURIComponent(ls)}`,{headers:{Accept:'application/json'}});
   if(!rr.ok)throw Error(`HTTP ${rr.status}`);
   const matches=await rr.json();if(!Array.isArray(matches))continue;
   const model=teamStats(matches);if(model.finished<8)continue;
   const byName=new Map([...model.stats.entries()].map(([n,v])=>[teamKey(n),v]));
   for(const m of matches){
    const kickoff=m.matchDateTime;if(!isUpcoming(kickoff)||m.matchIsFinished)continue;
    const hn=m.team1?.teamName,an=m.team2?.teamName;if(!hn||!an)continue;
    const hs=byName.get(teamKey(hn)),as=byName.get(teamKey(an));if(!hs||!as||hs.g<4||as.g<4)continue;
    // Leicht geglättete Teamraten, damit kleine Stichproben nicht überreagieren.
    const leagueAvg=(model.homeAvg+model.awayAvg)/2;
    const hAttack=(hs.gf/hs.g+leagueAvg)/(2*leagueAvg),hDef=(hs.ga/hs.g+leagueAvg)/(2*leagueAvg);
    const aAttack=(as.gf/as.g+leagueAvg)/(2*leagueAvg),aDef=(as.ga/as.g+leagueAvg)/(2*leagueAvg);
    const lh=Math.max(.25,Math.min(3.5,model.homeAvg*hAttack*aDef));
    const la=Math.max(.20,Math.min(3.2,model.awayAvg*aAttack*hDef));
    out.push(...goalMarkets(hn,an,m.leagueName||league.leagueName,kickoff,lh,la));
   }
  }catch(e){diag.push(`OpenLigaDB ${league.leagueName||league.leagueShortcut}: ${e.message}`)}
 }
 const unique=dedupe(out).filter(x=>isUpcoming(x.kickoff));
 diag.push(`OpenLigaDB Tormärkte: ${unique.length} Modellkandidaten aus Ligen mit ausreichender Historie; keine Livequoten verfügbar`);
 return unique;
}
async function skor(diag){let r=await fetch(SKOR,{headers:{Accept:'application/json'}});if(!r.ok)throw Error('Skorbot HTTP '+r.status);let p=await r.json(),a=p.matches||p||[],out=[];diag.push(`Skorbot: ${a.length} Rohspiele`);for(let m of a){if(!['scheduled','pending','not_started'].includes(String(m.status||'').toLowerCase()))continue;let k=m.kickoff||m.kickoff_utc||m.start_time;if(!isUpcoming(k))continue;let q=m.probabilities||m.prediction||{},p1=Number(q.home),px=Number(q.draw),p2=Number(q.away),sum=p1+px+p2;if(!(p1>=0&&px>=0&&p2>=0&&sum>0))continue;for(let [s,label,pb] of [['1X','Heim oder Unentschieden',(p1+px)/sum],['X2','Unentschieden oder Auswärts',(px+p2)/sum]])if(pb>=MIN_DC/100)out.push({home:m.home||m.home_team,away:m.away||m.away_team,league:m.competition||m.league||'Unbekannte Liga',kickoff:k,pick:s+' · '+label,prob:pb*100,source:'Skorbot'})}diag.push(`Skorbot: ${out.length} X1/X2-Kandidaten`);return out}
function dedupe(arr){const best=new Map();for(const x of arr){const k=key(x),old=best.get(k);if(!old||(Number(x.ev)||0)>(Number(old.ev)||0)||((Number(x.ev)||0)===(Number(old.ev)||0)&&x.prob>old.prob))best.set(k,x)}return [...best.values()].sort((a,b)=>(Number(b.ev)||0)-(Number(a.ev)||0)||b.prob-a.prob||new Date(a.kickoff)-new Date(b.kickoff))}
function tennisPicks(payload,diag){
  const picks=Array.isArray(payload?.picks)?payload.picks:[];
  const today=dateKey(new Date());
  const out=[];
  diag.push(`TIPERO: ${picks.length} veröffentlichte Tennispicks`);
  for(const x of picks){
    if(!x || x.source_type!=='public' || Number(x.is_locked)===1) continue;
    if(String(x.match_date||'')!==today) continue;
    const confidence=Number(x.confidence);
    if(!Number.isFinite(confidence) || confidence<60) continue;
    const home=String(x.player1||'').trim(), away=String(x.player2||'').trim();
    if(!home || !away || !x.pick) continue;
    const kickoff=x.start_time||x.kickoff||x.scheduled_at||x.startTime||null;
    if(kickoff && !isUpcoming(kickoff)) continue;
    out.push({home,away,league:[x.tour,x.tournament].filter(Boolean).join(' · ')||'Tennis',
      kickoff,matchDate:x.match_date,pick:String(x.pick),prob:confidence,source:'TIPERO · öffentlich'});
  }
  const seen=new Set();
  return out.sort((a,b)=>b.prob-a.prob).filter(x=>{
    const k=[x.matchDate,teamKey(x.home),teamKey(x.away)].join('|');
    if(seen.has(k)) return false; seen.add(k); return true;
  }).slice(0,5);
}
async function diagnosticJson(url,label,diag){
  const started=performance.now();
  let response;
  try{
    response=await fetch(url,{headers:{Accept:'application/json'}});
  }catch(e){
    const kind=e instanceof TypeError?'Netzwerk/CORS/Browserblockade':'Fetch-Fehler';
    diag.push(`${label}: FEHLER ${kind}: ${e.message||String(e)} (${Math.round(performance.now()-started)} ms)`);
    throw new Error(`${label}: ${kind} – ${e.message||String(e)}`);
  }
  const elapsed=Math.round(performance.now()-started);
  const contentType=response.headers.get('content-type')||'(kein Content-Type)';
  const text=await response.text();
  const preview=text.replace(/\s+/g,' ').slice(0,220)||'(leerer Antworttext)';
  diag.push(`${label}: HTTP ${response.status} ${response.statusText||''}; ${contentType}; ${elapsed} ms; ${text.length} Zeichen`);
  diag.push(`${label} Antwortvorschau: ${preview}`);
  if(!response.ok) throw new Error(`${label}: HTTP ${response.status} ${response.statusText}`);
  try{return JSON.parse(text)}catch(e){
    diag.push(`${label}: JSON-Fehler: ${e.message}`);
    throw new Error(`${label}: Antwort ist kein gültiges JSON`);
  }
}
async function fetchTennis(diag){
  const day=dateKey(new Date());
  const url=TENNIS_API+day;
  diag.push('TIPERO URL: '+url);
  const payload=await diagnosticJson(url,'TIPERO',diag);
  diag.push('TIPERO Struktur: '+Object.keys(payload||{}).slice(0,20).join(', '));
  diag.push('TIPERO Antwortstatus: ok=' + String(payload?.ok ?? 'nicht angegeben') + ', match_date=' + String(payload?.run?.match_date ?? day));
  const picks=Array.isArray(payload?.picks)?payload.picks:[];
  diag.push(`TIPERO Picks im JSON: ${picks.length}; Laufdatum=${day}`);
  const result=tennisPicks(payload,diag);
  diag.push(`TIPERO nach Filter: ${result.length}; geprüft=${picks.length}; öffentlich=${picks.filter(x=>x?.source_type==='public').length}; gesperrt=${picks.filter(x=>Number(x?.is_locked)===1).length}; Datum passend=${picks.filter(x=>String(x?.match_date||'')===day).length}; Confidence >=60=${picks.filter(x=>Number(x?.confidence)>=60).length}`);
  if(!picks.length && payload && typeof payload==='object') diag.push('TIPERO Hinweis: Antwort enthält kein Array "picks" oder dieses ist leer.');
  return result;
}

function espnFixtures(payload,tour,diag){
  const events=Array.isArray(payload?.events)?payload.events:[];
  const out=[]; let grouped=0, rawMatches=0;
  for(const event of events){
    const groups=Array.isArray(event.groupings)?event.groupings:[];
    const entries=[];
    for(const g of groups){
      const groupName=String(g.grouping?.displayName||g.name||'');
      const comps=Array.isArray(g.competitions)?g.competitions:[];
      grouped+=comps.length;
      if(/double/i.test(groupName)) continue;
      for(const c of comps) entries.push({c,groupName});
    }
    // Fallback for ESPN responses that expose competitions directly.
    if(!entries.length && Array.isArray(event.competitions))
      for(const c of event.competitions) entries.push({c,groupName:''});
    for(const {c,groupName} of entries){
      rawMatches++;
      const status=String(c.status?.type?.state||'').toLowerCase();
      if(['post','in'].includes(status)) continue;
      const competitors=Array.isArray(c.competitors)?[...c.competitors]:[];
      competitors.sort((a,b)=>{const oa=a.order!=null?Number(a.order):(a.homeAway==='home'?0:1);const ob=b.order!=null?Number(b.order):(b.homeAway==='home'?0:1);return oa-ob;});
      const names=competitors.map(v=>v.athlete?.displayName||v.athlete?.fullName||v.displayName||v.name||'').filter(Boolean);
      if(names.length<2 || /double/i.test(groupName) || names.some(n=>n.includes('/'))) continue;
      const start=c.date||c.startDate||event.date||null;
      if(!start || !isUpcoming(start)) continue;
      const type=String(c.type?.text||c.type?.slug||'');
      if(/double/i.test(type)) continue;
      out.push({home:names[0],away:names[1],league:[tour,event.name,groupName,c.round?.displayName].filter(Boolean).join(' · '),kickoff:start,surface:c.surface?.displayName||event.surface?.displayName||event.surface||null,pick:'Spielplan – keine Tippempfehlung',prob:null,source:'ESPN Spielplan'});
    }
  }
  if(diag) diag.push(`ESPN ${tour}: ${events.length} Turniere, ${grouped} Gruppenspiele, ${rawMatches} geprüfte Matches`);
  return out;
}
async function fetchTennisFixtures(diag){
  const date=new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()).replaceAll('-','');
  const urls=[ESPN_ATP,ESPN_WTA].map(u=>u+'?dates='+date+'&limit=300');
  const labels=['ESPN ATP','ESPN WTA'];
  const settled=await Promise.allSettled(urls.map((url,i)=>diagnosticJson(url,labels[i],diag)));
  const matches=[];
  for(let i=0;i<settled.length;i++){
    const item=settled[i];
    if(item.status==='rejected'){
      diag.push(`${labels[i]} Ergebnis: NICHT VERFÜGBAR – ${item.reason?.message||item.reason}`);
      continue;
    }
    const payload=item.value;
    const events=Array.isArray(payload?.events)?payload.events:[];
    diag.push(`${labels[i]} Struktur: keys=${Object.keys(payload||{}).slice(0,16).join(', ')}; events=${events.length}`);
    if(events.length) diag.push(`${labels[i]} erstes Event: keys=${Object.keys(events[0]||{}).join(', ')}; groupings=${Array.isArray(events[0]?.groupings)?events[0].groupings.length:0}; direkte competitions=${Array.isArray(events[0]?.competitions)?events[0].competitions.length:0}`);
    const before=matches.length;
    matches.push(...espnFixtures(payload,i===0?'ATP':'WTA',diag));
    diag.push(`${labels[i]} Ergebnis: ${matches.length-before} kommende Einzelspiele`);
  }
  const unique=new Map();
  for(const m of matches){const k=[teamKey(m.home),teamKey(m.away),m.kickoff].join('|');unique.set(k,m)}
  const out=[...unique.values()].sort((a,b)=>new Date(a.kickoff)-new Date(b.kickoff));
  diag.push(`ESPN Spielplan gesamt: ${out.length} kommende Einzelspiele (Datum ${date})`);
  return out;
}


// Independent ATP/WTA model based on historical match results.
// Sackmann-derived match data is CC BY-NC-SA 4.0: personal/non-commercial use only.
const TENNIS_DATA_URLS = {
  atp: [2026,2025,2024,2023].map(y=>
    `https://raw.githubusercontent.com/Aneeshers/tennis-sackmann-archive/main/atp/atp_matches_${y}.csv`
  ),
  wta: [2026,2025,2024,2023].map(y=>
    `https://raw.githubusercontent.com/Aneeshers/tennis-sackmann-archive/main/wta/wta_matches_${y}.csv`
  )
};
function parseCSV(text){
  const lines=String(text||'').replace(/^\uFEFF/,'').split(/\r?\n/).filter(Boolean);
  if(lines.length<2) return [];
  const splitLine=line=>{
    const out=[]; let cur='', quoted=false;
    for(let i=0;i<line.length;i++){
      const ch=line[i];
      if(ch==='"' && line[i+1]==='"' && quoted){cur+='"';i++;}
      else if(ch==='"') quoted=!quoted;
      else if(ch===',' && !quoted){out.push(cur);cur='';}
      else cur+=ch;
    }
    out.push(cur); return out;
  };
  const headers=splitLine(lines[0]).map(x=>x.trim());
  return lines.slice(1).map(line=>{
    const vals=splitLine(line), row={};
    headers.forEach((h,i)=>row[h]=(vals[i]||'').trim());
    return row;
  });
}
function normPlayer(s){
  return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .toLowerCase().replace(/\b(jr|sr|ii|iii|iv)\b/g,'')
    .replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ');
}
function eloExpected(a,b){return 1/(1+Math.pow(10,(b-a)/400))}
async function loadTourData(tour,diag){
  const urls=TENNIS_DATA_URLS[tour];
  const settled=await Promise.allSettled(urls.map(async url=>{
    const r=await fetch(url,{headers:{Accept:'text/csv'}});
    if(!r.ok) throw Error('HTTP '+r.status);
    const txt=await r.text();
    if(!txt.includes('winner_name') || !txt.includes('loser_name')) throw Error('CSV-Schema nicht erkannt');
    return {url,rows:parseCSV(txt)};
  }));
  const rows=[]; let ok=0, failed=0;
  settled.forEach((v,i)=>{
    if(v.status==='fulfilled'){
      ok++;
      diag.push(`Matchdaten ${tour.toUpperCase()} ${urls[i].split('/').pop()}: ${v.value.rows.length} Datensätze`);
      rows.push(...v.value.rows);
    }else{
      failed++;
      diag.push(`Matchdaten ${tour.toUpperCase()} ${urls[i].split('/').pop()}: nicht verfügbar (${v.reason?.message||v.reason})`);
    }
  });
  diag.push(`Matchdaten ${tour.toUpperCase()} Gesamt: ${rows.length} Datensätze aus ${ok}/${urls.length} verifizierten Tour-Dateien; ${failed} Quellen nicht verfügbar`);
  if(!rows.length) throw Error(`${tour.toUpperCase()}: keine historischen Matchdaten erreichbar`);
  return rows;
}
function buildTourRatings(rows){
  const overall=new Map(), surfaces=new Map(), recent=new Map(), h2h=new Map(), counts=new Map();
  const names=new Set();
  const get=(map,k)=>map.get(k)||1500;
  const bump=(map,k,v)=>map.set(k,v);
  const sorted=rows.map(r=>({r,date:String(r.tourney_date||'')})).filter(x=>
    x.r.winner_name && x.r.loser_name && /^\d{8}$/.test(x.date)
  ).sort((a,b)=>a.date.localeCompare(b.date));
  for(const {r,date} of sorted){
    const w=normPlayer(r.winner_name), l=normPlayer(r.loser_name);
    if(!w||!l) continue;
    names.add(w); names.add(l);
    const surf=String(r.surface||'').toLowerCase();
    const rw=get(overall,w), rl=get(overall,l);
    const ew=eloExpected(rw,rl), k=24;
    bump(overall,w,rw+k*(1-ew)); bump(overall,l,rl-k*(1-ew));
    if(surf){
      const sw=get(surfaces,w+'|'+surf), sl=get(surfaces,l+'|'+surf), es=eloExpected(sw,sl), sk=24;
      bump(surfaces,w+'|'+surf,sw+sk*(1-es)); bump(surfaces,l+'|'+surf,sl-sk*(1-es));
    }
    for(const [player,won] of [[w,true],[l,false]]){
      const arr=recent.get(player)||[]; arr.push({won,date}); if(arr.length>20) arr.shift(); recent.set(player,arr);
      counts.set(player,(counts.get(player)||0)+1);
    }
    const pair=[w,l].sort().join('|'), prior=h2h.get(pair)||{a:0,b:0};
    if(w===pair.split('|')[0]) prior.a++; else prior.b++;
    h2h.set(pair,prior);
  }
  return {overall,surfaces,recent,h2h,counts,names};
}
function playerMatch(name,ratings){
  const target=normPlayer(name);
  if(ratings.names.has(target)) return target;
  const tokens=target.split(' ').filter(Boolean);
  if(tokens.length<2) return null;
  const last=tokens[tokens.length-1], first=tokens[0];
  const candidates=[];
  for(const candidate of ratings.names){
    const ct=candidate.split(' ');
    const clast=ct[ct.length-1], cfirst=ct[0];
    if(clast!==last) continue;
    if(cfirst===first || (cfirst[0]===first[0] && first.length===1)) candidates.push(candidate);
  }
  if(candidates.length===1) return candidates[0];
  // Conservative token similarity fallback; accept only a unique strong match.
  const scored=[...ratings.names].map(candidate=>{
    const a=new Set(tokens), b=new Set(candidate.split(' '));
    const overlap=[...a].filter(x=>b.has(x)).length;
    return {candidate,score:overlap/Math.max(a.size,b.size)};
  }).sort((a,b)=>b.score-a.score);
  if(scored[0]?.score>=0.8 && (!scored[1] || scored[0].score-scored[1].score>=0.2)) return scored[0].candidate;
  return null;
}
function modelProbability(a,b,ratings,surface){
  const pa=playerMatch(a,ratings), pb=playerMatch(b,ratings);
  if(!pa||!pb) return {unmatched:[!pa?a:null,!pb?b:null].filter(Boolean)};
  const ca=ratings.counts.get(pa)||0, cb=ratings.counts.get(pb)||0;
  if(ca<8||cb<8) return {insufficient:[ca<8?`${a} (${ca})`:null,cb<8?`${b} (${cb})`:null].filter(Boolean)};
  const ra=ratings.overall.get(pa)||1500, rb=ratings.overall.get(pb)||1500;
  let diff=ra-rb, usedSurface=false;
  if(surface){
    const s=String(surface).toLowerCase();
    const sa=ratings.surfaces.get(pa+'|'+s), sb=ratings.surfaces.get(pb+'|'+s);
    if(sa&&sb){diff=diff*.65+(sa-sb)*.35;usedSurface=true;}
  }
  const formA=(ratings.recent.get(pa)||[]).slice(-10), formB=(ratings.recent.get(pb)||[]).slice(-10);
  const winA=formA.length?formA.filter(x=>x.won).length/formA.length:.5;
  const winB=formB.length?formB.filter(x=>x.won).length/formB.length:.5;
  diff += (winA-winB)*55;
  const pair=[pa,pb].sort().join('|'), h=ratings.h2h.get(pair);
  if(h){
    const aWins=pa===pair.split('|')[0]?h.a:h.b, total=h.a+h.b;
    if(total>=2) diff += ((aWins/total)-.5)*35;
  }
  const probability=eloExpected(1500+diff,1500);
  return {probability,ca,cb,usedSurface,formA:formA.length?winA:null,formB:formB.length?winB:null,matched:[pa,pb]};
}
async function createTennisModelTips(fixtures,diag){
  const results=await Promise.allSettled([loadTourData('atp',diag),loadTourData('wta',diag)]);
  const ratings={};
  ['atp','wta'].forEach((tour,i)=>{
    if(results[i].status==='fulfilled'){
      ratings[tour]=buildTourRatings(results[i].value);
      diag.push(`Tennis-Modell ${tour.toUpperCase()}: ${ratings[tour].counts.size} Spielerprofile`);
    }else diag.push(`Tennis-Modell ${tour.toUpperCase()} nicht verfügbar: ${results[i].reason?.message||results[i].reason}`);
  });
  const out=[]; let evaluated=0, unmatched=0, insufficient=0, below=0, challenger=0;
  for(const m of fixtures){
    const league=String(m.league||'').toLowerCase();
    const tour=league.includes('wta')?'wta':'atp';
    if(/challenger|itf|futures/i.test(league)){challenger++;diag.push(`Nicht bewertet: ${m.league} – Challenger/ITF-Ergebnisdaten sind in dieser Datenquelle nicht enthalten.`);continue;}
    if(!ratings[tour]) continue;
    const p=modelProbability(m.home,m.away,ratings[tour],m.surface);
    if(p.unmatched){unmatched++;diag.push(`Spieler nicht zugeordnet (${tour.toUpperCase()}): ${p.unmatched.join(' / ')} – ${m.home} vs. ${m.away}`);continue;}
    if(p.insufficient){insufficient++;diag.push(`Zu wenig Historie (${tour.toUpperCase()}): ${p.insufficient.join(' / ')} – ${m.home} vs. ${m.away}`);continue;}
    evaluated++;
    const confidence=p.probability*100;
    if(confidence>=60) out.push({
      home:m.home,away:m.away,league:m.league||'Tennis',kickoff:m.kickoff,
      pick:`${m.home} gewinnt`,prob:confidence,source:'Eigenes Elo-Modell',
      modelInfo:`Elo · ${p.ca}/${p.cb} Matches · ${p.usedSurface?'Belag berücksichtigt':'ohne Belagsdaten'}`
    });
    else if(confidence<=40) out.push({
      home:m.home,away:m.away,league:m.league||'Tennis',kickoff:m.kickoff,
      pick:`${m.away} gewinnt`,prob:(1-p.probability)*100,source:'Eigenes Elo-Modell',
      modelInfo:`Elo · ${p.ca}/${p.cb} Matches · ${p.usedSurface?'Belag berücksichtigt':'ohne Belagsdaten'}`
    });
    else below++;
  }
  const unique=new Map();
  for(const x of out){const k=[normPlayer(x.home),normPlayer(x.away),x.kickoff].join('|');unique.set(k,x);}
  const sorted=[...unique.values()].sort((a,b)=>b.prob-a.prob).slice(0,5);
  diag.push(`Eigenes Tennis-Modell: ${sorted.length} Tipps ≥60 %; Spiele=${fixtures.length}; bewertet=${evaluated}; Spieler nicht zugeordnet=${unmatched}; zu wenig Historie=${insufficient}; unter 60 %=${below}; Challenger/ITF nicht abgedeckt=${challenger}`);
  return sorted;
}

function renderFixtures(arr){
  const el=$('tennisFixtures');
  el.className='cards'+(arr.length?'':' empty');
  if(!arr.length){el.textContent='ESPN meldet derzeit keine kommenden Einzelspiele für heute. Das ist keine Aussage über alle Challenger-/ITF-Turniere.';return}
  el.innerHTML=arr.map(x=>`<article class="tip"><div class="tiptop"><span class="league">${esc(x.league)}</span><span>${fmt(x.kickoff)} Uhr</span></div><div class="teams">${esc(x.home)} – ${esc(x.away)}</div><div class="meta">Spielplan-Eintrag · keine eigene Gewinnwahrscheinlichkeit</div><span class="source">${esc(x.source)}</span></article>`).join('');
}

function render(id,arr,empty){if(id==='mainList'||id==='dcList')arr=arr.slice(0,5);let el=$(id);el.className='cards'+(arr.length?'':' empty');if(!arr.length){el.textContent=empty;return}el.innerHTML=arr.map(x=>`<article class="tip"><div class="tiptop"><span class="league">${esc(x.league)}</span><span>${x.kickoff?fmt(x.kickoff)+' Uhr':'Beginn nicht angegeben'}</span></div><div class="teams">${esc(x.home)} – ${esc(x.away)}</div><div class="pickrow"><span class="pick">${esc(x.pick)}</span><span class="prob">${x.prob.toFixed(1)} %</span></div>${x.odds?`<div class="meta">Erfasste Quote: ${x.odds.toFixed(2)}</div>`:''}${x.fairOdds?`<div class="meta">Faire Modellquote (keine Buchmacherquote): ${x.fairOdds.toFixed(2)}</div>`:''}${x.modelInfo?`<div class="meta">${esc(x.modelInfo)}</div>`:''}<span class="source">${esc(x.source)}</span></article>`).join('')}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function eligible(arr){return dedupe(arr).filter(x=>isUpcoming(x.kickoff)).sort((a,b)=>b.prob-a.prob||new Date(a.kickoff)-new Date(b.kickoff)).slice(0,MAX)}


const EVAL_KEY='surebetScannerEvaluation_v1';
const EVAL_CATEGORIES=['Fußball 1X2','Über/Unter 2,5 Tore','Beide Teams treffen','Risiko','Tennis'];

const SUPABASE_URL='https://uqtjwnvmrfbkxnixqtaf.supabase.co';
const SUPABASE_PUBLISHABLE_KEY='sb_publishable_W8TCA6XiSlWFH4uNHSsxVQ_40XCgRk5';
let supabaseClient=null, cloudUser=null, cloudSyncBusy=false, cloudSyncTimer=null;
function cloudStatus(message){const el=$('cloudState');if(el)el.textContent=message}
function authMessage(message,isError=false){const el=$('authMessage');if(el){el.textContent=message;el.style.color=isError?'#fca5a5':''}}
function syncMessage(message,isError=false){const el=$('syncMessage');if(el){el.textContent=message;el.style.color=isError?'#fca5a5':''}}
function updateAuthUi(){
 const form=$('authForm'),logged=$('authLoggedIn');
 if(!form||!logged)return;
 form.hidden=!!cloudUser;logged.hidden=!cloudUser;
 cloudStatus(cloudUser?'Angemeldet · synchronisiert':'Nicht angemeldet');
 if(cloudUser)$('authUserEmail').textContent=cloudUser.email||'Angemeldet';
}
function localToCloudRow(x){
 return {id:x.id, user_id:cloudUser.id, category:x.category, home:x.home||'', away:x.away||'',
  league:x.league||null, kickoff:x.kickoff||null, pick:x.pick||null,
  probability:Number(x.prob)||0, result:x.result||'offen', stake:2,
  odds:x.odds===''||x.odds==null?null:Number(x.odds),
  saved_at:x.savedAt||new Date().toISOString(), updated_at:x.updatedAt||x.savedAt||new Date().toISOString()};
}
function cloudRowToLocal(r){
 return {id:r.id,category:r.category,home:r.home||'',away:r.away||'',league:r.league||'',kickoff:r.kickoff||'',
  pick:r.pick||'',prob:Number(r.probability)||0,result:r.result||'offen',stake:2,
  odds:r.odds==null?'':String(r.odds),savedAt:r.saved_at||new Date().toISOString(),updatedAt:r.updated_at||r.saved_at||new Date().toISOString()};
}
async function pushEvaluationCloud(items){
 if(!supabaseClient||!cloudUser||cloudSyncBusy||!items.length)return;
 const rows=items.map(localToCloudRow);
 const {error}=await supabaseClient.from('scanner_tips').upsert(rows,{onConflict:'id'});
 if(error)throw error;
}
async function syncEvaluationCloud(){
 if(!supabaseClient||!cloudUser||cloudSyncBusy)return;
 cloudSyncBusy=true;cloudStatus('Synchronisiere …');syncMessage('Tipp-Verlauf wird abgeglichen …');
 try{
  const {data,error}=await supabaseClient.from('scanner_tips').select('*').order('saved_at',{ascending:false});
  if(error)throw error;
  const local=readEvaluation(),merged=new Map();
  for(const x of local)merged.set(x.id,x);
  for(const row of (data||[])){
   const remote=cloudRowToLocal(row),old=merged.get(remote.id);
   const remoteTime=new Date(remote.updatedAt||remote.savedAt).getTime()||0;
   const localTime=old?(new Date(old.updatedAt||old.savedAt).getTime()||0):0;
   if(!old||remoteTime>=localTime)merged.set(remote.id,remote);
  }
  const all=[...merged.values()].sort((a,b)=>new Date(b.savedAt)-new Date(a.savedAt)).slice(0,2000);
  localStorage.setItem(EVAL_KEY,JSON.stringify(all));
  const {error:upsertError}=await supabaseClient.from('scanner_tips').upsert(all.map(localToCloudRow),{onConflict:'id'});
  if(upsertError)throw upsertError;
  renderEvaluation();cloudStatus('Verbunden · aktuell');syncMessage(`${all.length} Tipps synchronisiert. Dieser Stand gilt auf PC und Handy.`);
 }catch(e){
  cloudStatus('Synchronisierung fehlgeschlagen');syncMessage('Fehler bei der Synchronisierung: '+(e.message||String(e)),true);
 }finally{cloudSyncBusy=false}
}
function scheduleCloudSync(){
 if(!cloudUser||cloudSyncBusy)return;
 clearTimeout(cloudSyncTimer);
 cloudSyncTimer=setTimeout(async()=>{
  try{await pushEvaluationCloud(readEvaluation());cloudStatus('Verbunden · gespeichert');syncMessage('Änderungen in der gemeinsamen Datenbank gespeichert.')}
  catch(e){cloudStatus('Speicherfehler');syncMessage('Speichern fehlgeschlagen: '+(e.message||String(e)),true)}
 },350);
}
async function initCloudSync(){
 if(!window.supabase?.createClient){cloudStatus('Verbindungsbibliothek nicht geladen');authMessage('Die Supabase-Bibliothek konnte nicht geladen werden. Bitte Internetverbindung prüfen.',true);return}
 supabaseClient=window.supabase.createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY);
 supabaseClient.auth.onAuthStateChange((_event,session)=>{
  cloudUser=session?.user||null;updateAuthUi();
  if(cloudUser)setTimeout(()=>syncEvaluationCloud(),0);
 });
 const {data,error}=await supabaseClient.auth.getSession();
 if(error){authMessage(error.message,true);return}
 cloudUser=data.session?.user||null;updateAuthUi();
 if(cloudUser)await syncEvaluationCloud();
}
async function signIn(){
 const email=$('authEmail').value.trim(),password=$('authPassword').value;
 if(!email||!password){authMessage('Bitte E-Mail-Adresse und Passwort eingeben.',true);return}
 authMessage('Anmeldung läuft …');
 const {error}=await supabaseClient.auth.signInWithPassword({email,password});
 if(error)authMessage(error.message,true);else authMessage('Angemeldet. Synchronisierung startet …');
}
async function signUp(){
 const email=$('authEmail').value.trim(),password=$('authPassword').value;
 if(!email||!password){authMessage('Bitte E-Mail-Adresse und Passwort eingeben.',true);return}
 if(password.length<6){authMessage('Das Passwort muss mindestens 6 Zeichen haben.',true);return}
 authMessage('Konto wird erstellt …');
 const {data,error}=await supabaseClient.auth.signUp({email,password,options:{emailRedirectTo:'https://forexinfok.github.io/surebet-scanner/'}});
 if(error)authMessage(error.message,true);
 else if(data.session)authMessage('Konto erstellt und angemeldet.');
 else authMessage('Konto erstellt. Bitte bestätige deine E-Mail über den Link in deinem Postfach. Danach hier anmelden.');
}

function readEvaluation(){try{return JSON.parse(localStorage.getItem(EVAL_KEY)||'[]')}catch(e){return []}}
function saveEvaluation(items){try{localStorage.setItem(EVAL_KEY,JSON.stringify(items.slice(0,2000)));scheduleCloudSync();return true}catch(e){$('status').textContent='Auswertung konnte nicht gespeichert werden: Browser-Speicher ist voll oder deaktiviert.';return false}}
function evaluationId(x,category){return [category,x.kickoff||x.matchDate||'',teamKey(x.home),teamKey(x.away),x.pick].join('|')}
function recordEvaluationTips(groups){
 let items=readEvaluation(),known=new Set(items.map(x=>x.id)),added=0;
 for(const [category,arr] of Object.entries(groups)){
  for(const x of arr){
   const id=evaluationId(x,category);if(known.has(id))continue;
   items.unshift({id,category,home:x.home||'',away:x.away||'',league:x.league||'',kickoff:x.kickoff||'',pick:x.pick||'',prob:Number(x.prob)||0,stake:2,odds:'',result:'offen',savedAt:new Date().toISOString()});
   known.add(id);added++;
  }
 }
 if(added)saveEvaluation(items);
 renderEvaluation();
 return added;
}
function setEvaluationResult(id,result){
 const items=readEvaluation(),i=items.findIndex(x=>x.id===id);if(i<0)return;
 items[i].result=result;items[i].stake=2;items[i].updatedAt=new Date().toISOString();saveEvaluation(items);renderEvaluation();
}
function setEvaluationOdds(id,value){
 const items=readEvaluation(),i=items.findIndex(x=>x.id===id);if(i<0)return;
 const odds=Number(value);
 items[i].odds=value===''?'':(Number.isFinite(odds)&&odds>1?odds:'');
 saveEvaluation(items);renderEvaluation();
}
function evaluationMetrics(items){
 const settled=items.filter(x=>x.result==='gewonnen'||x.result==='verloren'||x.result==='storniert');
 const wins=settled.filter(x=>x.result==='gewonnen').length,losses=settled.filter(x=>x.result==='verloren').length;
 let staked=0,returned=0,known=0;
 for(const x of settled){
  if(x.result==='storniert')continue;
  const stake=2,odds=Number(x.odds);
  staked+=stake;
  if(x.result==='verloren'){known++;continue}
  if(x.result==='gewonnen'&&Number.isFinite(odds)&&odds>1){returned+=stake*odds;known++}
 }
 const profit=returned-staked;
 return {total:items.length,open:items.filter(x=>x.result==='offen').length,wins,losses,hit:wins+losses?wins/(wins+losses)*100:0,staked,returned,profit,known};
}
function renderEvaluation(){
 const items=readEvaluation(),summary=$('evaluationSummary'),openList=$('evaluationOpenList'),breakdown=$('evaluationBreakdown');
 if(!summary||!openList||!breakdown)return;
 const m=evaluationMetrics(items);
 const cutoff=Date.now()-7*24*60*60*1000;
 const recent=items.filter(x=>new Date(x.savedAt).getTime()>=cutoff);
 const recentMetrics=evaluationMetrics(recent);
 $('evaluationOpenCount').textContent=m.open;
 $('evaluationTotal').textContent=`${m.total} gespeicherte Tipps`;
 summary.innerHTML=[
  ['Gespeicherte Tipps',m.total],['Noch offen',m.open],['Gewonnen',m.wins],['Verloren',m.losses],
  ['Trefferquote gesamt',m.wins+m.losses?m.hit.toFixed(1)+' %':'–'],
  ['Trefferquote 7 Tage',recentMetrics.wins+recentMetrics.losses?recentMetrics.hit.toFixed(1)+' %':'–'],
  ['Einsatz gesamt',m.staked.toFixed(2)+' €'],
  ['Auszahlung',m.returned.toFixed(2)+' €'],
  ['Bilanz',m.known?((m.profit>=0?'+':'')+m.profit.toFixed(2)+' €'):'–']
 ].map(([label,value])=>`<div class="evaluation-stat"><span>${label}</span><strong>${value}</strong></div>`).join('');
 const pending=items.filter(x=>x.result==='offen');
 if(!pending.length){openList.className='evaluation-open-list empty';openList.textContent='Keine offenen Tipps.'}
 else{
  openList.className='evaluation-open-list';
  openList.innerHTML=pending.slice(0,100).map(x=>`<article class="evaluation-item" data-eval-id="${esc(x.id)}"><div class="evaluation-item-main"><b>${esc(x.home)} – ${esc(x.away)}</b><span>${esc(x.category)} · ${esc(x.pick)} · ${Number(x.prob).toFixed(1)} %</span><small>${x.kickoff?esc(fmt(x.kickoff)+' Uhr'):'Spielzeit nicht angegeben'} · Einsatz: 2,00 €</small><label class="evaluation-odds-label">Gespielte Quote<input type="number" min="1.01" step="0.01" inputmode="decimal" data-eval-odds value="${x.odds!==''&&x.odds!=null?esc(x.odds):''}" placeholder="z. B. 1,65"></label></div><div class="evaluation-item-actions"><button type="button" data-eval-result="gewonnen">Gewonnen</button><button type="button" data-eval-result="verloren">Verloren</button><button type="button" data-eval-result="storniert" class="eval-void">Storniert</button></div></article>`).join('');
 }
 breakdown.innerHTML=EVAL_CATEGORIES.map(category=>{
  const group=items.filter(x=>x.category===category),s=evaluationMetrics(group);
  return `<div class="evaluation-row"><b>${category}</b><span>${s.wins} W · ${s.losses} V · ${s.open} offen</span><strong>${s.wins+s.losses?s.hit.toFixed(1)+' %':'–'}</strong></div>`;
 }).join('');
}

async function resetEvaluation(){
 if(!window.confirm('Wirklich die gesamte Tipp-Auswertung löschen? Alle gespeicherten Tipps und Ergebnisse werden entfernt.'))return;
 const btn=$('resetEvaluationBtn');if(btn){btn.disabled=true;btn.textContent='Wird zurückgesetzt …'}
 try{
  if(cloudUser){
   if(!supabaseClient)throw Error('Cloud-Verbindung ist nicht verfügbar. Bitte erneut anmelden.');
   if(cloudSyncBusy)throw Error('Bitte warte, bis die Synchronisierung abgeschlossen ist.');
   cloudSyncBusy=true;clearTimeout(cloudSyncTimer);
   const {error}=await supabaseClient.from('scanner_tips').delete().eq('user_id',cloudUser.id);
   if(error)throw error;
  }
  localStorage.setItem(EVAL_KEY,'[]');
  renderEvaluation();
  if(cloudUser){cloudStatus('Verbunden · Auswertung leer');syncMessage('Alle Tipps und Ergebnisse wurden in der Cloud und auf diesem Gerät gelöscht. PC und Handy starten bei null.')}
  else{syncMessage('Lokale Auswertung gelöscht. Für PC und Handy bitte anmelden und den Reset dort mit Cloud-Verbindung durchführen.')}
 }catch(e){
  syncMessage('Zurücksetzen fehlgeschlagen: '+(e.message||String(e)),true);
  alert('Die Auswertung konnte nicht vollständig zurückgesetzt werden: '+(e.message||String(e))+'\nBitte prüfe die Supabase-Löschberechtigung.');
 }finally{cloudSyncBusy=false;if(btn){btn.disabled=false;btn.textContent='Auswertung zurücksetzen'}}
}

document.addEventListener('change',e=>{
 const item=e.target.closest('.evaluation-item');
 if(item&&e.target.matches('[data-eval-odds]'))setEvaluationOdds(item.dataset.evalId,e.target.value);
});
document.addEventListener('click',e=>{
 const item=e.target.closest('.evaluation-item');
 if(item&&e.target.dataset.evalResult)setEvaluationResult(item.dataset.evalId,e.target.dataset.evalResult);
});

let searchRunning=false;
let autoSearchTimer=null;
let autoSearchEnabled=false;
const AUTO_SEARCH_INTERVAL=10*60*1000;


const NEW_TIPS_STORAGE_KEY='surebet_scanner_seen_tip_keys_v155';
function tipNoticeKey(x){
 const date=x.matchDate||dateKey(parseDate(x.kickoff)||new Date());
 const market=String(x.pick||'').toLowerCase().replace(/[–—-]/g,'-').replace(/\s+/g,' ').trim();
 return [date,teamKey(x.home),teamKey(x.away),market].join('|');
}
function updateNewTipsNotice(allTips){
 const el=$('newTipsNotice');
 const unique=new Map();
 for(const x of allTips){const k=tipNoticeKey(x);if(!unique.has(k))unique.set(k,x);}
 const current=[...unique.entries()];
 let previous=[];
 try{previous=JSON.parse(localStorage.getItem(NEW_TIPS_STORAGE_KEY)||'[]');if(!Array.isArray(previous))previous=[];}catch(e){previous=[];}
 const known=new Set(previous);
 if(previous.length===0){
  localStorage.setItem(NEW_TIPS_STORAGE_KEY,JSON.stringify(current.map(([k])=>k).slice(-3000)));
  el.className='new-tips-notice';
  el.textContent=`Erster Suchlauf: ${current.length} aktuelle Tipps gefunden. Neue Tipps werden ab dem nächsten Suchlauf angezeigt.`;
  return;
 }
 const fresh=current.filter(([k])=>!known.has(k)).map(([,x])=>x);
 current.forEach(([k])=>known.add(k));
 localStorage.setItem(NEW_TIPS_STORAGE_KEY,JSON.stringify([...known].slice(-3000)));
 if(fresh.length){
  el.className='new-tips-notice is-new';
  const lines=fresh.slice(0,5).map(x=>`${x.home} – ${x.away}: ${x.pick}`);
  el.innerHTML=`<strong>${fresh.length} neue${fresh.length===1?'r Tipp':' Tipps'} gefunden!</strong>`+
    lines.map(x=>`<span class="new-tip-line">${esc(x)}</span>`).join('')+
    (fresh.length>5?`<span class="new-tip-line">und ${fresh.length-5} weitere …</span>`:'');
 }else{
  el.className='new-tips-notice';
  el.textContent='Keine neuen Tipps seit dem letzten Suchlauf.';
 }
}

async function search(){
 if(searchRunning) return;
 searchRunning=true;
 let b=$('searchBtn');b.disabled=true;b.textContent='Suche läuft …';$('status').className='status';$('status').textContent='Datenquellen werden abgefragt …';
 let diag=[`Abruf: ${new Date().toLocaleString('de-AT',{timeZone:TZ})}`],main=[],risk=[],tennis=[],goals=[];
 try{
  let r=await fetch(API,{headers:{Accept:'application/json'}});
  if(!r.ok)throw Error('TipsAudit HTTP '+r.status);
  let p=await r.json(),n=norm(p,diag);main=n.main;risk=n.risk;
  try{goals=await openLigaMarkets(diag);const riskGoals=goals.filter(x=>x.prob>=RISK_MIN_PROB&&x.prob<RISK_MAX_PROB).sort((a,b)=>Math.abs(a.prob-55)-Math.abs(b.prob-55));const chosen=[];for(const x of riskGoals){if(chosen.some(y=>key(y)===key(x)))continue;chosen.push(x);if(chosen.length>=RISK_MAX)break;}risk=dedupe([...risk,...chosen]).sort((a,b)=>(b.ev||0)-(a.ev||0)||Math.abs(a.prob-55)-Math.abs(b.prob-55)).slice(0,RISK_MAX)}catch(e){diag.push('OpenLigaDB Tormodell nicht verfügbar: '+e.message)}
  const fm=eligible(main);
  const overUnder=goals.filter(x=>/^(Über|Unter) 2,5 Tore$/.test(x.pick)&&x.prob>=50&&x.prob<=80).sort((a,b)=>b.prob-a.prob).slice(0,5);
  const btts=goals.filter(x=>/^Beide Teams treffen – (Ja|Nein)$/.test(x.pick)&&x.prob>=50&&x.prob<=80).sort((a,b)=>b.prob-a.prob).slice(0,5);
  const marketKey=x=>String(x.pick||'').toLowerCase().replace(/[–—-]/g,'-').replace(/\s+/g,' ').trim();
  const dedicatedMarketKeys=new Set([...overUnder,...btts].map(x=>key(x)+'|'+marketKey(x)));
  risk=risk.filter(x=>!dedicatedMarketKeys.has(key(x)+'|'+marketKey(x)));
  render('mainList',fm,'Keine passenden, noch nicht gestarteten Fußballtipps.');
  render('overUnderList',overUnder,'Keine ausreichend belastbaren Über/Unter-2,5-Modellschätzungen für kommende Spiele.');
  render('bttsList',btts,'Keine ausreichend belastbaren BTTS-Modellschätzungen für kommende Spiele.');
  render('riskList',risk,'Heute gibt es keine Risiko-Tipps, die alle Qualitätsfilter erfüllen. Es werden keine Tipps erzwungen.');
  $('mainCount').textContent=fm.length;$('overUnderCount').textContent=overUnder.length;$('bttsCount').textContent=btts.length;$('riskCount').textContent=risk.length;
  diag.push(`Über/Unter 2,5: ${overUnder.length}/5 angezeigt (Modellbereich 50–80 %; Tagesziel 3, keine erzwungene Auffüllung)`);
  diag.push(`Beide Teams treffen: ${btts.length}/5 angezeigt (Modellbereich 50–80 %; Tagesziel 3, keine erzwungene Auffüllung)`);
  diag.push(`Aktuelle Tipps: 1X2 ${fm.length}/${MAX}; Über/Unter ${overUnder.length}/5; BTTS ${btts.length}/5; Risiko ${risk.length}/${RISK_MAX}`);
  let fixtures=[];
  try{fixtures=await fetchTennisFixtures(diag);renderFixtures(fixtures)}catch(e){renderFixtures([]);diag.push('ESPN Spielplan Fehler: '+e.message)}
  try{
    const own=await createTennisModelTips(fixtures,diag);
    let publicTips=[];
    try{publicTips=await fetchTennis(diag)}catch(e){diag.push('TIPERO Zusatzquelle nicht verfügbar: '+e.message)}
    const combined=[...own,...publicTips].sort((a,b)=>b.prob-a.prob).slice(0,5);
    tennis=combined;
    recordEvaluationTips({'Fußball 1X2':fm,'Über/Unter 2,5 Tore':overUnder,'Beide Teams treffen':btts,'Risiko':risk,'Tennis':tennis});
    updateNewTipsNotice([...fm,...overUnder,...btts,...risk,...tennis]);
    render('tennisList',tennis,'Keine belastbaren Tennisprognosen mit mindestens 60 % Modellwahrscheinlichkeit. Es werden keine Tipps künstlich erzeugt.');
    $('tennisCount').textContent=tennis.length;
    diag.push(`Tennis-Tipps gesamt: ${tennis.length}/5 (eigenes Modell=${own.length}, TIPERO öffentlich=${publicTips.length})`);
    $('status').textContent=`Suchlauf abgeschlossen: ${fm.length} 1X2-Tipps, ${overUnder.length} Über/Unter-Tipps, ${btts.length} BTTS-Tipps, ${risk.length} Risiko-Tipps, ${tennis.length} Tennistipps und ${fixtures.length} Spielplan-Einträge.`;
  }catch(e){
    render('tennisList',[],'Eigenes Tennis-Modell derzeit nicht verfügbar. Bitte Diagnose prüfen.');
    $('tennisCount').textContent='0';
    recordEvaluationTips({'Fußball 1X2':fm,'Über/Unter 2,5 Tore':overUnder,'Beide Teams treffen':btts,'Risiko':risk});
    updateNewTipsNotice([...fm,...overUnder,...btts,...risk]);
    diag.push('Tennis-Modell Fehler: '+e.message);
    $('status').textContent=`Suchlauf abgeschlossen: ${fm.length} 1X2-Tipps, ${overUnder.length} Über/Unter-Tipps, ${btts.length} BTTS-Tipps, ${risk.length} Risiko-Tipps, 0 eigene Tennisprognosen und ${fixtures.length} Spielplan-Einträge.`;
  }
 }catch(e){
  $('status').className='status error';$('status').textContent='Fußball-Abruf nicht möglich: '+e.message+'. Tennis wird bei einem erfolgreichen Fußballabruf separat geladen.';
  diag.push('FEHLER: '+e.message,'Wenn CORS blockiert, ist ein kleiner sicherer API-Proxy erforderlich.');
 }finally{
  $('diagnostics').textContent=diag.join('\n');b.disabled=false;b.textContent='Jetzt suchen';
  searchRunning=false;
  if(autoSearchEnabled) $('autoSearchState').textContent='Automatik aktiv · nächste Suche in spätestens 10 Minuten';
 }
}


function setAutoSearch(enabled){
 autoSearchEnabled=!!enabled;
 const toggle=$('autoSearchBtn');
 const state=$('autoSearchState');
 if(autoSearchTimer){clearInterval(autoSearchTimer);autoSearchTimer=null;}
 if(autoSearchEnabled){
  toggle.textContent='Automatik ausschalten';
  toggle.classList.add('auto-active');
  state.textContent='Automatik aktiv · Suche startet jetzt, danach alle 10 Minuten';
  search();
  autoSearchTimer=setInterval(()=>{
   if(!document.hidden && !searchRunning) search();
  },AUTO_SEARCH_INTERVAL);
 }else{
  toggle.textContent='Automatik einschalten';
  toggle.classList.remove('auto-active');
  state.textContent='Automatik ausgeschaltet';
 }
}

renderEvaluation();
$('signInBtn')?.addEventListener('click',signIn);
$('signUpBtn')?.addEventListener('click',signUp);
$('signOutBtn')?.addEventListener('click',async()=>{if(supabaseClient){const {error}=await supabaseClient.auth.signOut();if(error)syncMessage(error.message,true);else{cloudUser=null;updateAuthUi();syncMessage('Abgemeldet. Die lokale Kopie bleibt auf diesem Gerät erhalten.')}}});
$('syncNowBtn')?.addEventListener('click',syncEvaluationCloud);
$('resetEvaluationBtn')?.addEventListener('click',resetEvaluation);
initCloudSync().catch(e=>{cloudStatus('Verbindungsfehler');authMessage(e.message||String(e),true)});
$('searchBtn').addEventListener('click',search);$('autoSearchBtn').addEventListener('click',()=>setAutoSearch(!autoSearchEnabled));document.querySelectorAll('.tab').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('.tab,.panel').forEach(x=>x.classList.remove('active'));b.classList.add('active');$(b.dataset.tab).classList.add('active')}));
function clock(){$('clock').textContent=new Intl.DateTimeFormat('de-AT',{timeZone:TZ,dateStyle:'short',timeStyle:'short'}).format(new Date())}clock();setInterval(clock,30000);
if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
