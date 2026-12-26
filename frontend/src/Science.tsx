import {memo} from 'react'
import {Score, Out} from './Score'
import {model, saved, landmark, leave} from './model'
import {recent, matched, forcing} from './evidence'

const names = {
  linear:'Linear tilt recharge', mix:'Mixture of recharge and empirical survival',
  scaled:'Scaled recharge', exp20:'Exponential recharge (Exp20)',
  gamma:'Gamma renewal', weibull_min:'Weibull minimum renewal',
  fullAFT:'Full landmark accelerated failure time', lognorm:'Lognormal renewal',
  mean:'Surviving pause mean', median:'Surviving pause median',
  durationAFT:'Prior duration accelerated failure time', invgauss:'Inverse Gaussian renewal',
  spring:'Fortnightly spring–neap tide', M2:'M2 semidiurnal tide', pressure:'NOAA Hilo barometric pressure'
}
const sources = [
  ['Dec 26 HVO daily update at issue','https://volcanoes.usgs.gov/hans-public/notice/DOI-USGS-HVO-2026-12-26T18:45:15+00:00'],
  ['USGS HVO · Kīlauea','https://www.usgs.gov/volcanoes/kilauea'],
  ['USGS publication · Inflation and fountaining','https://pubs.usgs.gov/publication/70283076'],
  ['HVO Volcano Watch · Forecasting with tilt data','https://www.usgs.gov/observatories/hvo/news/volcano-watch-ups-and-downs-episode-forecasting-using-tilt-data'],
  ['UNR Nevada Geodetic Laboratory','https://geodesy.unr.edu/']
]

function Scores({rows,title}:{rows:typeof recent | typeof matched,title:string}){
  return <div className="scrollTable" role="region" aria-label={title} tabIndex={0}>
    <table><caption>{title}</caption>
      <thead><tr><th rowSpan={2} scope="col">Model</th><th colSpan={5}>Walk-forward</th><th colSpan={5}>Leave-one-out</th></tr>
        <tr>{Array(2).fill(['n','MAE (d)','RMSE (d)','50%','80%']).flat().map((label,i)=>
          <th scope="col" key={i}>{label}</th>)}</tr></thead>
      <tbody>{rows.map(([key,...values])=><tr key={key} data-model={key}>
        <th scope="row">{names[key]}</th>
        {values.map((value,i)=><td key={i}>{i===1 && <Score value={Number(value)}/>}{value}</td>)}
      </tr>)}</tbody>
    </table>
  </div>
}

export const Science = memo(function Science(){
  return <>
    <h3 className="comparison">Methods &amp; evidence</h3>
    <section className="science">
      <h2>Independent statistical forecast</h2>
      <p>This is not an official USGS forecast. The estimates below assume the sequence continues and Episode 59 had yet to begin at issue on Sat Dec 26, 2026, 9:11 AM HST.</p>
      <p><b>Allow days of uncertainty.</b> Clock times reproduce the calculation. Onset probabilities don’t measure the chance of daytime viewing. An overnight episode can end before a visit.</p>
      <details><summary>Tilt recharge &amp; sensitivity</summary>
        <p>At the average recovery rate R/a, the time to replace Episode 58’s tilt loss is <b>m = a · D / R ≈ 13.78 d</b> from cessation. D = 15.7 µrad lost, R = 13.9 µrad recovered and a = 12.20 d at the bulletin (12.199 d before rounding to hundredths).</p>
        <p>For total pause duration T, <b>log T ~ Normal(log m, σ²)</b>, truncated to T &gt; t_elapsed. Given survival to the elapsed pause age, the chance of onset by t is 1 − S(t)/S(t_elapsed), where S is lognormal survival. Conditioning shifts the median later than tilt parity.</p>
        <p>σ = 0.22 is an assumed log-scale width. It was not independently estimated. Holding the issued inputs fixed gives these chances of onset before <b>Sat Jan 2, 2027, 6:00 AM HST</b>.</p>
        <table className="widths"><thead><tr><th>σ</th><th>Onset before departure</th></tr></thead>
          <tbody>{[0.15,0.22,0.35].map(sigma=><tr key={sigma}><th scope="row">{sigma}</th><td>{Math.round(model(saved,sigma)(landmark,leave))}%</td></tr>)}</tbody>
        </table>
        <p>For that same cutoff, linear tilt recharge gives <b>90%</b>, Weibull renewal <b>58%</b> and lognormal renewal <b>51%</b>. The renewal models use historical pause lengths without this cycle’s tilt recovery.</p>
      </details>
      <details><summary>Backtests · 12 models across 15 recent pauses</summary>
        <p>All 15 pauses survived to the 12.179-day historical cutoff. Walk-forward fits use only earlier completed pauses. Leave-one-out (LOO) also uses later cycles, so it tests sensitivity and cannot measure real-time performance.</p>
        <p>Linear recharge led among models covering all 15 cases, but its central 50% interval captured only <b>5/15 (33%)</b>. The 80% interval captured 12/15. The 52-day interruption after Episode 54 dominates squared errors. Selecting the model on these same results may overstate performance.</p>
        <p>n counts scored pauses. Lower mean absolute error (MAE) and root mean squared error (RMSE) in days are better. The 50% and 80% columns show observed coverage of central intervals. Scroll sideways for all columns.</p>
        <Scores rows={recent} title="Recent surviving pauses with bulletin inputs"/>
        <p>On the same 11 forward cases, Weibull edges ahead at 5.38 d MAE versus 5.54 d for linear recharge. More training data allow 14 matched LOO cases. The ranking changes with the sample.</p>
        <Scores rows={matched} title="Strict intersection of all candidates"/>
      </details>
      <details><summary>Summit observations at issue</summary>
        <p><b>UWD tilt.</b> Recovery reached 13.9 µrad, 89% of the 15.7 µrad loss. The rate picked up to about 0.9 µrad/day.</p>
        <p><b>Summit extension.</b> Independent UNR rapid GPS daily solutions for Dec 15–24 UTC show UWEV–CRIM +50.1 mm, UWEV–BYRL +42.4 mm and UWEV–OUTL +33.3 mm. These horizontal distance changes do not measure uplift. Daily lag and revisions limit their use for timing.</p>
        <p><b>USGS seismicity.</b> Within 6 km of the summit and at depths ≤5 km, the 30 days to Dec 26 contained 2 events, M2.15 on Dec 9 and M1.89 on Dec 24. The 9:01 AM HST check found 0 in the preceding 24 hours. HVO reported low continuous tremor. Catalog silence cannot rule out tremor or imminent onset.</p>
        <p><b>SO₂ emissions.</b> The Dec 20 measurement of 3,600 t/day falls within HVO’s typical pause range of 2,000–5,000 t/day.</p>
      </details>
      <details><summary>Tides &amp; pressure · No predictive gain</summary>
        <p>At one day into each pause, adding tidal phase or regional pressure to a baseline duration model increased forward error. Positive MAE gain would indicate improvement. The forecast excludes all three terms.</p>
        <div className="scrollTable" role="region" aria-label="External forcing tests" tabIndex={0}>
          <table><thead><tr><th>Added term</th><th>Forward n</th><th>MAE gain (d)</th><th>Permutation p</th><th>Bonferroni p</th></tr></thead>
            <tbody>{forcing.map(([key,...values])=><tr key={key}><th scope="row">{names[key]}</th>{values.map((v,i)=><td key={i}>{v}</td>)}</tr>)}</tbody>
          </table>
        </div>
        <p>Each test used 999 permutations of the added predictor within chronological blocks of roughly six cases, repeating forward fits with outcomes and clock controls fixed. Small samples and serial dependence limit the power to detect effects.</p>
      </details>
      <details><summary>Primary sources &amp; methodology</summary>
        {sources.map(([label,url])=><a key={url} href={url} target="_blank" rel="noopener noreferrer">{label} <Out/></a>)}
      </details>
    </section>
  </>
})
