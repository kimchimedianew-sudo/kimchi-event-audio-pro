// Generates the built-in royalty-free sound effects (synthesized from math, our own work — CC0)
// into resources/sfx/. Requires ffmpeg on PATH. Re-run only when changing the sounds.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const out = path.resolve(import.meta.dirname, '..', 'resources', 'sfx');
fs.mkdirSync(out, { recursive: true });
const R = 'random(0)*2-1';
const sfx = {
  'drumroll.wav': [`(${R})*(0.25+0.55*t/3.2)*(0.55+0.45*abs(sin(2*PI*13*t)))*lt(t,3.2) + (${R})*exp(-6*(t-3.2))*gte(t,3.2) + sin(2*PI*55*t)*exp(-5*(t-3.2))*gte(t,3.2)`, 4.6, 'highpass=f=120,lowpass=f=9000'],
  'whoosh.wav': [`(${R})*pow(sin(PI*t/1.3),3)`, 1.3, 'bandpass=f=1200:w=1800,lowpass=f=6000'],
  'impact.wav': [`sin(2*PI*(70*t-18*t*t))*exp(-3*t)*0.9 + (${R})*exp(-22*t)*0.7`, 2.2, 'lowpass=f=5000'],
  'boom.wav': [`sin(2*PI*(48*t-8*t*t))*exp(-1.6*t) + (${R})*exp(-2.5*t)*0.5`, 3.5, 'lowpass=f=1800'],
  'riser.wav': [`(sin(2*PI*(180*t+90*t*t))*0.35 + (${R})*0.25)*pow(t/4,2)`, 4, 'highpass=f=150'],
  'transition_sweep.wav': [`(${R})*sin(PI*t/2)`, 2, 'bandpass=f=2000:w=3000'],
  'countdown_beeps.wav': [`0.5*sin(2*PI*880*t)*lt(mod(t,1),0.18)*lt(t,3) + 0.55*sin(2*PI*1320*t)*gte(t,3)*lt(t,3.9)*exp(-1.2*(t-3))`, 4.2, 'afade=t=out:st=3.9:d=0.3'],
  'chime.wav': [`0.5*sin(2*PI*1046.5*t)*exp(-3*t) + 0.5*sin(2*PI*784*(t-0.45))*exp(-3*(t-0.45))*gte(t,0.45)`, 2.2, 'aecho=0.8:0.6:60:0.3'],
  'gameshow_ding.wav': [`(0.5*sin(2*PI*1568*t)+0.3*sin(2*PI*3136*t)+0.2*sin(2*PI*4704*t))*exp(-2.2*t)`, 2.5, 'aecho=0.8:0.5:40:0.25'],
  'lucky_tick.wav': [`(${R})*lt(mod(t*(16-3.4*t),1),0.06)*lt(t,4.2)*0.9`, 4.6, 'bandpass=f=3000:w=4000'],
  'funny_boing.wav': [`sin(2*PI*(260*t + 9*sin(2*PI*11*t)))*exp(-2.2*t)`, 1.6, 'lowpass=f=4000'],
  'ending_sting.wav': [`(sin(2*PI*523.25*t)*gte(t,0) + sin(2*PI*659.25*t)*gte(t,0.15) + sin(2*PI*783.99*t)*gte(t,0.3) + sin(2*PI*1046.5*t)*gte(t,0.45))*0.22*exp(-0.9*t)`, 3.5, 'aecho=0.8:0.6:80:0.3'],
  'reveal_sting.wav': [`(sin(2*PI*261.63*t)+0.6*sin(2*PI*523.25*t)+0.5*sin(2*PI*329.63*t)+0.5*sin(2*PI*392*t)+0.3*sin(2*PI*784*t))*0.18*min(1,t/0.8)*if(lt(t,1.6),1,exp(-1.5*(t-1.6))) + (${R})*0.5*exp(-15*(t-1.6))*gte(t,1.6)`, 4, 'aecho=0.8:0.7:90:0.35'],
  'victory_hits.wav': [`sin(2*PI*(80*t-30*t*t))*exp(-7*t) + sin(2*PI*(80*(t-0.35)))*exp(-7*(t-0.35))*gte(t,0.35) + sin(2*PI*(80*(t-0.7)))*exp(-7*(t-0.7))*gte(t,0.7) + 1.2*sin(2*PI*(60*(t-1.2)))*exp(-3*(t-1.2))*gte(t,1.2) + (${R})*exp(-10*(t-1.2))*gte(t,1.2)*0.6`, 3, 'lowpass=f=6000'],
};
for (const [name, [expr, dur, filt]] of Object.entries(sfx)) {
  const f = path.join(out, name);
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc='${expr}':s=48000:d=${dur}`,
    '-af', `${filt},alimiter=limit=0.89,aformat=channel_layouts=stereo`, '-ar', '48000', '-c:a', 'pcm_s16le', f]);
  console.log('ok', name);
}
fs.writeFileSync(path.join(out, 'LICENSE.txt'), 'These sound effects were synthesized mathematically by scripts/gen-sfx.mjs for KIMCHI EVENT AUDIO PRO.\nThey contain no third-party recordings and are dedicated to the public domain (CC0).\n');
