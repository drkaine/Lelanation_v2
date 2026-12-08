/**
 * Gabarit « Tableau de bord » (V2) de l'infographie de fin de patch, en HTML autonome
 * (capturé en PNG par `patchInfographicJob`). Pur, testé dans `tests/poller/unit/infographic`.
 */
import type { InfographicChampion, InfographicData, InfographicLang, RoleKey } from './patchInfographicData.js'

interface Texts {
  title: string
  sub: string
  region: Record<string, string>
  k: [string, string, string, string]
  cols: [string, string, string, string]
  lab: { pop: string; wr: string; ban: string }
  roles: Record<RoleKey, string>
  objTitle: string
  objHint: string
  sideTitle: string
  sideHint: string
  blue: string
  red: string
  obj: Record<string, string>
  foot: (n: string, patch: string, region: string) => string
}

const ROLES: Record<RoleKey, string> = { TOP: 'Top', JUNGLE: 'Jungle', MIDDLE: 'Mid', BOTTOM: 'ADC', SUPPORT: 'Supp' }

const T: Record<InfographicLang, Texts> = {
  fr: {
    title: 'Bilan du patch',
    sub: 'Ranked Solo/Duo · toutes divisions · données Lelanation',
    region: { ALL: 'Toutes régions', EUW1: 'EUW', KR: 'Corée' },
    k: ['Parties analysées', 'Pourcentage Surrender', 'Pourcentage d’OTP', 'Durée la plus fréquente'],
    cols: ['Les plus joués', 'Meilleur WR', 'Les plus bannis', 'Rois de leur rôle'],
    lab: { pop: 'PR', wr: 'WR', ban: 'ban' },
    roles: ROLES,
    objTitle: 'Winrate après le premier…',
    objHint: 'objectif',
    sideTitle: 'Winrate par côtés et durée',
    sideHint: 'répartition',
    blue: 'Bleu',
    red: 'Rouge',
    obj: { inhibitor: 'Inhibiteur', baron: 'Baron', tower: 'Tour', riftHerald: 'Héraut', dragon: 'Dragon', firstBlood: 'First blood', horde: 'Larves' },
    foot: (n, p, r) => `${n} parties classées analysées · patch ${p} · ${r}`,
  },
  en: {
    title: 'Patch recap',
    sub: 'Ranked Solo/Duo · all ranks · Lelanation data',
    region: { ALL: 'All regions', EUW1: 'EUW', KR: 'Korea' },
    k: ['Games analyzed', 'Surrender rate', 'OTP rate', 'Most common length'],
    cols: ['Most played', 'Highest WR', 'Most banned', 'Kings of their role'],
    lab: { pop: 'PR', wr: 'WR', ban: 'ban' },
    roles: ROLES,
    objTitle: 'Win rate after the first…',
    objHint: 'objective',
    sideTitle: 'Winrate by side & length',
    sideHint: 'breakdown',
    blue: 'Blue',
    red: 'Red',
    obj: { inhibitor: 'Inhibitor', baron: 'Baron', tower: 'Tower', riftHerald: 'Rift Herald', dragon: 'Dragon', firstBlood: 'First blood', horde: 'Voidgrubs' },
    foot: (n, p, r) => `${n} ranked games analyzed · patch ${p} · ${r}`,
  },
}

const CSS = `
:root{--navy:#0e1b33;--chrome:#08101f;--gold:#c89b3c;--gold2:#c8aa6e;--goldl:#f0e6d2;--goldd:#785a28;--teal:#0ac8b9;--teal2:#0397ab;--blue:#2a7fff;--red:#e2574c;--muted:#8a94a8}
*{box-sizing:border-box}body{margin:0;background:var(--navy);color:var(--goldl);font-family:Inter,system-ui,sans-serif}
.w{width:1000px;background:var(--navy);padding:14px;display:grid;grid-template-columns:minmax(0,1fr);gap:8px}.w *{min-width:0}
.top{display:flex;align-items:center;gap:16px}.top img{width:56px}.top h1{margin:0;font:700 40px 'Barlow Condensed';text-transform:uppercase;letter-spacing:.04em}.top h1 span{color:var(--gold)}
.top p{margin:0;color:var(--muted);font-size:13px}.chips{margin-left:auto;display:flex;flex-direction:column;gap:6px;align-items:flex-end}
.chip{padding:6px 16px;border:1px solid var(--teal);color:var(--teal);border-radius:999px;font:700 18px 'Barlow Condensed';letter-spacing:.1em;white-space:nowrap}.chip.g{border-color:var(--gold);color:var(--gold);text-transform:uppercase}
.kpis,.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
.k{background:var(--chrome);border:1px solid #c89b3c30;border-radius:10px;padding:14px 16px}.k small{display:block;font-size:11px;text-transform:uppercase;letter-spacing:.12em;color:var(--muted)}.k b{font:700 32px 'Barlow Condensed';color:var(--goldl)}.k b.t{color:var(--teal)}
.box{background:var(--chrome);border:1px solid #c89b3c30;border-radius:10px;padding:14px}
.box h3{margin:0 0 10px;font:700 17px 'Barlow Condensed';text-transform:uppercase;letter-spacing:.08em;color:var(--gold);display:flex;justify-content:space-between}.box h3 em{font:500 11px Inter;color:var(--muted);font-style:normal;align-self:center}
.r{display:grid;grid-template-columns:18px 40px 1fr auto;gap:8px;align-items:center;padding:6px 0;border-top:1px solid #ffffff0d}.r:first-of-type{border:0}.r.rl{grid-template-columns:40px 1fr auto}
.r .n{font:700 16px 'Barlow Condensed';color:var(--muted)}.r img{width:40px;height:40px;border-radius:8px;border:1px solid #c89b3c60}
.r .nm{font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.r .sub{font-size:10px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.r .v{font:700 19px 'Barlow Condensed';color:var(--teal)}
.mini{height:3px;background:#ffffff10;border-radius:2px;margin-top:3px}.mini i{display:block;height:100%;background:var(--teal);border-radius:2px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.ob{display:grid;grid-template-columns:96px 1fr 58px;gap:10px;align-items:center;font-size:13px;margin:6px 0}.ob .bar{height:10px;background:#ffffff10;border-radius:5px}.ob .bar i{display:block;height:100%;border-radius:5px;background:linear-gradient(90deg,var(--goldd),var(--gold))}.ob b{text-align:right;font:700 17px 'Barlow Condensed'}
.donut{display:flex;align-items:center;gap:20px}.lg div{display:flex;align-items:center;gap:8px;font-size:13px;margin:6px 0}.lg i{width:10px;height:10px;border-radius:2px}
.hist{display:flex;align-items:flex-end;gap:6px;height:120px;margin-top:6px}.hist div{flex:1;text-align:center;font-size:11px;color:var(--muted)}.hist i{display:block;background:var(--teal2);border-radius:4px 4px 0 0;margin-bottom:4px}.hist div.mx i{background:var(--teal)}
.hist b{display:block;font:600 13px 'Barlow Condensed';color:var(--goldl)}
.ft{display:flex;justify-content:space-between;color:var(--muted);font-size:12px;padding-top:4px}.ft b{color:var(--gold2)}
`

const FONTS =
  '<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">'

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c])

export function formatPct(x: number, lang: InfographicLang): string {
  const s = String(Math.round(x * 100) / 100)
  return lang === 'fr' ? `${s.replace('.', ',')} %` : `${s}%`
}

const formatInt = (n: number, lang: InfographicLang) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, lang === 'fr' ? ' ' : ',')

export function renderInfographicHtml(d: InfographicData, lang: InfographicLang, opts: { assetBase: string }): string {
  const t = T[lang]
  const f = (x: number) => formatPct(x, lang)
  const img = (id: string) => `${opts.assetBase}images/game/latest/champion/${encodeURIComponent(id)}.png`
  const n = formatInt(d.matches, lang)
  const regionName = esc(t.region[d.region] ?? d.region)
  const maxOf = (list: InfographicChampion[], k: 'pop' | 'ban') => Math.max(1, ...list.map((c) => c[k]))
  const mx = { pop: maxOf(d.pop, 'pop'), ban: maxOf(d.ban, 'ban') }

  type Kind = 'pop' | 'wr' | 'ban' | 'role'
  const row = (i: number, c: InfographicChampion & { role?: RoleKey }, k: Kind) => {
    let val: number, sub: string, width: number
    if (k === 'role') {
      val = c.wr
      sub = `${t.roles[c.role!]} · ${f(c.pop)} ${t.lab.pop}`
      width = c.wr
    } else {
      val = c[k]
      sub = (['pop', 'wr', 'ban'] as const)
        .filter((kk) => kk !== k)
        .map((kk) => `${f(c[kk])} ${t.lab[kk]}`)
        .join(' · ')
      width = k === 'wr' ? val : (val / mx[k]) * 100
    }
    const rank = k === 'role' ? '' : `<span class="n">${i}</span>`
    return `<div class="r${k === 'role' ? ' rl' : ''}">${rank}<img src="${img(c.id)}" alt=""><div><div class="nm">${esc(c.name[lang])}</div><div class="sub">${sub}</div><div class="mini"><i style="width:${Math.min(100, width)}%"></i></div></div><span class="v">${f(val)}</span></div>`
  }
  const lists: Array<[Kind, Array<InfographicChampion & { role?: RoleKey }>]> = [
    ['pop', d.pop],
    ['wr', d.wr],
    ['ban', d.ban],
    ['role', d.roles],
  ]
  const boxes = lists
    .map(([k, L], j) => `<div class="box"><h3>${t.cols[j]}</h3>${L.map((c, i) => row(i + 1, c, k)).join('')}</div>`)
    .join('')
  const obs = d.obj
    .map(([k, p]) => `<div class="ob"><span>${esc(t.obj[k] ?? k)}</span><div class="bar"><i style="width:${p}%"></i></div><b>${f(p)}</b></div>`)
    .join('')
  const circ = 2 * Math.PI * 52
  const donut = `<svg width="140" height="140" viewBox="0 0 140 140"><circle cx="70" cy="70" r="52" fill="none" stroke="var(--red)" stroke-width="18"/><circle cx="70" cy="70" r="52" fill="none" stroke="var(--blue)" stroke-width="18" stroke-dasharray="${(circ * d.blue) / 100} ${circ}" transform="rotate(-90 70 70)"/><text x="70" y="76" text-anchor="middle" fill="#f0e6d2" font-family="Barlow Condensed" font-weight="700" font-size="22">${f(d.blue)}</text></svg>`
  const dmax = Math.max(0, ...d.dur.map((x) => x.pct))
  const hist = d.dur
    .map((x) => `<div class="${x.pct === dmax ? 'mx' : ''}"><b>${f(x.pct)}</b><i style="height:${dmax ? (x.pct / dmax) * 80 : 0}px"></i>${x.label}</div>`)
    .join('')
  const commonLength = d.dur.find((x) => x.pct === dmax)?.label ?? '—'

  const body = `<div class="w"><div class="top"><img src="${opts.assetBase}favicon.svg" alt=""><div><h1>${t.title} <span>${esc(d.patch)}</span></h1><p>${t.sub}</p></div><div class="chips"><div class="chip">PATCH ${esc(d.patch)}</div><div class="chip g">${regionName}</div></div></div>
<div class="kpis"><div class="k"><small>${t.k[0]}</small><b>${n}</b></div><div class="k"><small>${t.k[1]}</small><b class="t">${f(d.surrender)}</b></div><div class="k"><small>${t.k[2]}</small><b class="t">${f(d.otp)}</b></div><div class="k"><small>${t.k[3]}</small><b>${commonLength} min</b></div></div>
<div class="grid">${boxes}</div>
<div class="two"><div class="box"><h3>${t.objTitle}<em>${t.objHint}</em></h3>${obs}</div>
<div class="box"><h3>${t.sideTitle}<em>${t.sideHint}</em></h3><div class="donut">${donut}<div class="lg"><div><i style="background:var(--blue)"></i>${t.blue} ${f(d.blue)}</div><div><i style="background:var(--red)"></i>${t.red} ${f(d.red)}</div></div></div><div class="hist">${hist}</div></div></div>
<div class="ft"><span><b>LELANATION</b> · lelanation.fr</span><span>${t.foot(n, esc(d.patch), regionName)}</span></div></div>`

  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>Lelanation · ${esc(d.patch)} · ${regionName}</title>${FONTS}<style>${CSS}</style></head><body>${body}</body></html>`
}
