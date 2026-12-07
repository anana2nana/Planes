import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blocks, findGasItems, gasAlert, gasChange, gasMonthly, greenAlert, levels, nextQuarterStart, parseEsiosPvpc, parseGasResolution, parseReDataPvpc, tomorrowAlert, type GasPeriod, type HourPrice } from '../src/lib/energy.ts'

// Un día típico: barato de madrugada y a mediodía (sol), caro por la tarde-noche.
const DAY = [110, 100, 95, 90, 92, 100, 120, 150, 140, 115, 90, 70, 60, 55, 58, 75, 110, 160, 190, 200, 185, 160, 140, 120]
const hours: HourPrice[] = DAY.map((mwh, h) => ({ h, p: mwh / 1000 }))

test('ESIOS: archivo 70 por horas, con comas, y por cuartos de hora', () => {
  const json = { PVPC: DAY.map((v, h) => ({ Dia: '07/12/2026', Hora: `${String(h).padStart(2, '0')}-${String(h + 1).padStart(2, '0')}`, PCB: v.toFixed(2).replace('.', ','), CYM: '1,00' })) }
  const r = parseEsiosPvpc(json, '2026-12-07')
  assert.equal(r.length, 24)
  assert.deepEqual(r[13], { h: 13, p: 0.055 })
  assert.deepEqual(parseEsiosPvpc(json, '2026-12-08'), [])
  assert.deepEqual(parseEsiosPvpc({ nada: 1 }, '2026-12-07'), [])
  const q = { PVPC: DAY.flatMap((v, h) => [0, 15, 30, 45].map((m, k) => ({ Dia: '07/12/2026', Hora: `${String(h).padStart(2, '0')}:${m}-…`, PCB: String(v + k) }))) }
  const rq = parseEsiosPvpc(q, '2026-12-07')
  assert.equal(rq.length, 24)
  assert.deepEqual(rq[0], { h: 0, p: 0.1115 })
})

test('REData: valores del PVPC del día', () => {
  const json = {
    included: [
      { type: 'Precio mercado spot (€/MWh)', attributes: { values: [{ value: 1, datetime: '2026-12-07T00:00:00.000+01:00' }] } },
      { type: 'PVPC (€/MWh)', attributes: { title: 'PVPC', values: DAY.map((v, h) => ({ value: v, datetime: `2026-12-07T${String(h).padStart(2, '0')}:00:00.000+01:00` })) } },
    ],
  }
  const r = parseReDataPvpc(json, '2026-12-07')
  assert.equal(r.length, 24)
  assert.deepEqual(r[19], { h: 19, p: 0.2 })
})

test('colores por tercios y tramos verdes', () => {
  const lv = levels(hours)
  assert.equal(lv.filter((x) => x === 'green').length, 8)
  assert.equal(lv.filter((x) => x === 'red').length, 8)
  assert.equal(lv[13], 'green')
  assert.equal(lv[19], 'red')
  const g = blocks(hours, 'green')
  assert.deepEqual(g.map((b) => [b.start, b.end]), [[3, 5], [10, 16]])
})

test('aviso al empezar la luz barata (de 8 a 22) y el de mañana', () => {
  assert.equal(greenAlert(hours, 2), null) // de madrugada no
  assert.equal(greenAlert(hours, 11), null) // ya había empezado
  const a = greenAlert(hours, 10)!
  assert.equal(a.title, '💡 Luz barata ahora')
  assert.match(a.body, /^Hasta las 16:00 · 0,068 €\/kWh de media \(lo más barato, a las 13:00\)/)
  // Un tramo que viene de la madrugada y sigue a las 8: se avisa a las 8.
  const night = hours.map((x) => (x.h >= 2 && x.h <= 9 ? { ...x, p: 0.05 } : { ...x, p: 0.2 }))
  assert.match(greenAlert(night, 8)!.body, /^Hasta las 10:00/)
  const t = tomorrowAlert(hours)!
  assert.equal(t.body, 'Más barata: 10:00–16:00. Lo mejor, a las 13:00 (0,055 €/kWh); evita las 19:00 (0,200 €/kWh).')
})

test('BOE: encuentra la resolución de la TUR en el sumario', () => {
  const sumario = {
    data: {
      sumario: {
        diario: [
          {
            seccion: [
              { departamento: { nombre: 'X', epigrafe: [{ item: { identificador: 'BOE-A-2026-100', titulo: 'Real Decreto sobre otra cosa.' } }] } },
              {
                departamento: [
                  {
                    nombre: 'MINISTERIO PARA LA TRANSICIÓN ECOLÓGICA Y EL RETO DEMOGRÁFICO',
                    epigrafe: { item: [{ identificador: 'BOE-A-2026-20123', titulo: 'Resolución de 25 de septiembre de 2026, de la Dirección General de Política Energética y Minas, por la que se publican las tarifas de último recurso de gas natural.' }] },
                  },
                ],
              },
            ],
          },
        ],
      },
    },
  }
  assert.deepEqual(findGasItems(sumario).map((x) => x.id), ['BOE-A-2026-20123'])
  assert.deepEqual(findGasItems({ data: null }), [])
})

const RES = `<documento><texto>
<p>… las tarifas de último recurso que se aplicarán desde las 0 horas del día 1 de octubre de 2026 …</p>
<table class="tabla"><thead><tr><th>Tarifa</th><th>Consumo anual</th><th>Término fijo<br/>–<br/>€/cliente/mes</th><th>Término variable<br/>–<br/>cent&#8364;/kWh</th></tr></thead>
<tbody><tr><td>TUR.1</td><td>Consumo inferior o igual a 5.000 kWh/año</td><td>4,71</td><td>5,432 100</td></tr>
<tr><td>TUR.2</td><td>Consumo superior a 5.000 kWh/año e inferior o igual a 15.000 kWh/año</td><td>9,30</td><td>4,876543</td></tr>
<tr><td>TUR.3</td><td>Consumo superior a 15.000 kWh/año</td><td>32,57</td><td>4,301234</td></tr></tbody></table></texto></documento>`

test('BOE: lee los precios de la TUR y desde cuándo', () => {
  const r = parseGasResolution(RES, '2026-09-26')!
  assert.equal(r.from, '2026-10-01')
  assert.deepEqual(r.tur.TUR1, { fixed: 4.71, variable: 0.054321 })
  assert.deepEqual(r.tur.TUR2, { fixed: 9.3, variable: 0.048765 })
  assert.equal(r.tur.TUR3!.fixed, 32.57)
  // En €/kWh y sin fecha en el texto: el trimestre siguiente.
  const eur = RES.replace('cent&#8364;/kWh', '€/kWh').replace('5,432 100', '0,054321').replace('día 1 de octubre de 2026', 'próximo trimestre')
  const r2 = parseGasResolution(eur, '2026-12-27')!
  assert.equal(r2.from, '2027-01-01')
  assert.equal(r2.tur.TUR1!.variable, 0.054321)
  assert.equal(parseGasResolution('<p>nada</p>', '2026-09-26'), null)
  assert.equal(nextQuarterStart('2026-03-28'), '2026-04-01')
})

test('gas: cambio, coste al mes y aviso', () => {
  const base = { boeId: '', title: '', url: '', published: '' }
  const before: GasPeriod = { ...base, from: '2026-07-01', tur: { TUR1: { fixed: 4.6, variable: 0.05 } } }
  const now: GasPeriod = { ...base, from: '2026-10-01', tur: { TUR1: { fixed: 4.71, variable: 0.0543 } } }
  assert.equal(gasChange(now, before, 'TUR1'), 8.6)
  assert.equal(gasChange(now, undefined, 'TUR1'), null)
  assert.equal(gasMonthly(now.tur.TUR1!, 3000), 18.29)
  assert.equal(gasAlert(now, before, 'TUR1')!.body, 'Desde el 1 de octubre, TUR 1: 0,0543 €/kWh (sube un 8,6 %) y 4,71 € al mes de fijo.')
  assert.equal(gasAlert(now, before, 'TUR2'), null)
})
