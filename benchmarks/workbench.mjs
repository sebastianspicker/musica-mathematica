import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const root = process.cwd();
const label = (process.argv[2] ?? 'current').replace(/[^a-zA-Z0-9_-]/g, '_');
const drawingStatement = 'let drawing = draw(current.figure.kind, runs, measures, empty);';
const server = await createServer({ root, server: { host: '127.0.0.1', port: 5193, strictPort: true, watch: null }, plugins: [{ name: 'temporary-render-profile', enforce: 'pre', transform(code, id) {
 if (id.endsWith('/src/main.tsx')) return 'import "/benchmarks/workbenchProfileMain.tsx";';
 if (id.endsWith('/src/ui/figures/LessonFigure.tsx')) {
  if (!code.includes(drawingStatement)) throw new Error(`LessonFigure.tsx no longer contains "${drawingStatement}"; update the drawing counter.`);
  return code.replace(drawingStatement, `if (window.__profile) window.__profile.geometry += 1;\n  ${drawingStatement}`);
 }
} }] });
await server.listen();
const browser = await chromium.launch();
try {
 const page = await browser.newPage({ viewport: {width:1440,height:1000}, reducedMotion:'no-preference' });
 await page.goto('http://127.0.0.1:5193/#/labs/phase-proportion/lessons/from-bpm-to-period');
 await page.getByLabel('Moving line', {exact:true}).check();
 const runs=[];
 for(let i=0;i<5;i++) {
  await page.getByRole('button',{name:'Reset',exact:true}).click();
  await page.getByRole('button',{name:'Play',exact:true}).click();
  await page.waitForTimeout(2000);
  await page.evaluate(()=>window.__profile={durations:[],geometry:0});
  await page.waitForTimeout(5000);
  runs.push(await page.evaluate(()=>{ const p=window.__profile; window.__profile=null; return p; }));
 }
 const durations=runs.flatMap(r=>r.durations).sort((a,b)=>a-b);
 const result={label,browser:browser.version(),viewport:'1440x1000',mode:'Vite development React StrictMode Profiler',workload:'From BPM to Period synthetic playback, deterministic demo factors and two saved trials, controlled local fixture, 5 repeats of 2s warmup + 5s sampled playback',unit:'milliseconds actualDuration per React commit',median:durations[Math.floor(durations.length*.5)],p95:durations[Math.ceil(durations.length*.95)-1],commits:runs.map(r=>r.durations.length),geometry:runs.map(r=>r.geometry),runs};
 console.log(JSON.stringify({...result,runs:undefined}));
 const samplesPath=join(tmpdir(),`mm-workbench-${label}.json`);
 await writeFile(samplesPath,JSON.stringify(result,null,2));
 console.log(`Raw samples: ${samplesPath}`);
} finally { await browser.close(); await server.close(); }
