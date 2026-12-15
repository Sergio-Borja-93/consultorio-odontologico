'use strict';
/* ===== Consultorio Odontológico — PWA (datos solo en este celular) ===== */

// ---------- utilidades ----------
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const isoD = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hoy = () => isoD(new Date());
const parseD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return isoD(d); };
const fF = s => s ? s.split('-').reverse().join('-') : '';
const mesDe = s => s.slice(0, 7);
const addMes = (m, n) => { const [y, mm] = m.split('-').map(Number); const d = new Date(y, mm - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const nomMes = m => { const [y, mm] = m.split('-').map(Number); return `${MESES[mm - 1]} ${y}`; };
const diaLargo = s => `${DIAS[parseD(s).getDay()]} ${fF(s)}`;
const inicioSemana = s => addDays(s, -((parseD(s).getDay() + 6) % 7));
const miles = n => Math.round(n || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const gs = n => 'Gs ' + miles(n);
const corto = n => n >= 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n || 0);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const sum = a => a.reduce((t, x) => t + (x.monto || 0), 0);
const aMin = h => { const [a, b] = h.split(':').map(Number); return a * 60 + b; };
const num = v => Math.round(Number(String(v).replace(/\./g, '').replace(',', '.')) || 0);

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2200);
}

// ---------- almacenamiento (IndexedDB) ----------
const idb = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('odontologia-movil', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  get(k) {
    return new Promise((res, rej) => {
      const q = this.db.transaction('kv').objectStore('kv').get(k);
      q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
    });
  },
  set(k, v) {
    return new Promise((res, rej) => {
      const tx = this.db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(v, k);
      tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
    });
  }
};

const VACIO = () => ({
  pacientes: [], tratamientos: [], pagos: [], gastos: [], citas: [],
  catalogo: [
    ['Consulta', 100000], ['Limpieza', 200000], ['Extracción', 250000], ['Restauración (resina)', 250000],
    ['Endodoncia', 800000], ['Blanqueamiento', 1200000], ['Prótesis', 1500000], ['Ortodoncia', 3500000]
  ].map(([nombre, precio]) => ({ id: uid(), nombre, precio })),
  config: {
    consultorio: 'Consultorio', pin: '', ultimoRespaldo: null,
    msgCita: 'Hola {nombre}, te recordamos tu cita el {fecha} a las {hora} en {consultorio}. ¡Te esperamos! 😊',
    msgDeuda: 'Hola {nombre}, te escribimos de {consultorio}. Te recordamos que tenés un saldo pendiente de {saldo}. ¡Gracias!'
  }
});
const CATEG_GASTO = ['Materiales', 'Laboratorio', 'Instrumental', 'Otros'];
const METODOS = ['Efectivo', 'Transferencia', 'Tarjeta'];

let D;
async function guardar() {
  try { await idb.set('db', D); }
  catch (e) { alert('No se pudo guardar: ' + e.message); }
}

// ---------- datos derivados ----------
const pac = id => D.pacientes.find(p => p.id === id);
const nomP = id => pac(id)?.nombre || '—';
const pacLabel = p => p.tel ? `${p.nombre} · ${p.tel}` : p.nombre;
const pagadoT = t => sum(D.pagos.filter(p => p.tratamientoId === t.id));
const saldoT = t => Math.max(0, t.total - pagadoT(t));
const deudaP = pid => D.tratamientos.filter(t => t.pacienteId === pid).reduce((a, t) => a + saldoT(t), 0);
const porCobrar = () => D.tratamientos.reduce((a, t) => a + saldoT(t), 0);
const pagosMes = m => D.pagos.filter(p => mesDe(p.fecha) === m);
const gastosMes = m => D.gastos.filter(g => mesDe(g.fecha) === m);
const activos = () => D.pacientes.filter(p => p.activo !== false).sort((a, b) => a.nombre.localeCompare(b.nombre));

function resolverPac(v) {
  v = (v || '').trim(); if (!v) return null;
  const exacto = D.pacientes.find(p => pacLabel(p) === v);
  if (exacto) return exacto;
  const porNombre = D.pacientes.filter(p => p.nombre.toLowerCase() === v.toLowerCase());
  return porNombre.length === 1 ? porNombre[0] : null;
}
function asegurarPac(v) {
  const p = resolverPac(v); if (p) return p;
  const nombre = (v || '').trim(); if (!nombre) return null;
  if (!confirm(`"${nombre}" no está registrado.\n¿Crear paciente nuevo?`)) return null;
  const n = { id: uid(), nombre, tel: '', alergias: '', notas: '', activo: true, creado: hoy() };
  D.pacientes.push(n); return n;
}

// ---------- WhatsApp ----------
function waNum(tel) {
  let d = String(tel || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0')) d = '595' + d.slice(1);       // 0981... -> 595981...
  else if (d.length === 9 && d.startsWith('9')) d = '595' + d; // 981...
  return d;
}
function waLink(tel, msg) {
  const n = waNum(tel); if (!n) return '';
  return `https://wa.me/${n}` + (msg ? `?text=${encodeURIComponent(msg)}` : '');
}
function plantilla(txt, vars) { return txt.replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m); }
const primerNombre = n => (n || '').trim().split(/\s+/)[0];
function msgCita(c) {
  const p = pac(c.pacienteId);
  return plantilla(D.config.msgCita, { nombre: primerNombre(p?.nombre), fecha: diaLargo(c.fecha), hora: c.hora, consultorio: D.config.consultorio });
}
function msgDeuda(p) {
  return plantilla(D.config.msgDeuda, { nombre: primerNombre(p.nombre), saldo: gs(deudaP(p.id)), consultorio: D.config.consultorio });
}
function waBtn(tel, msg, txt = 'WhatsApp', cls = 'mini wa') {
  const l = waLink(tel, msg);
  return l ? `<a class="${cls}" href="${esc(l)}" target="_blank" rel="noopener">${txt}</a>`
           : `<button class="${cls}" data-act="sin-tel" style="opacity:.45">${txt}</button>`;
}

// ---------- estado de pantalla ----------
const S = { tab: 'inicio', dia: hoy(), fechaCaja: hoy(), periodo: 'mes', mesRep: mesDe(hoy()), caja: 'ing', buscar: '' };

function render() {
  $('#titulo').textContent = D.config.consultorio || 'Consultorio';
  document.querySelectorAll('.nav button').forEach(b => b.classList.toggle('on', b.dataset.t === S.tab));
  $('#main').innerHTML = VISTAS[S.tab]();
}

// rango de fechas [desde, hasta] del filtro de Caja
function rangoCaja() {
  const f = S.fechaCaja;
  if (S.periodo === 'dia') return [f, f];
  if (S.periodo === 'semana') { const ini = inicioSemana(f); return [ini, addDays(ini, 6)]; }
  const m = mesDe(f); return [m + '-01', addDays(addMes(m, 1) + '-01', -1)];
}

// ---------- vistas ----------
const VISTAS = {
  inicio() {
    const h = hoy(), m = mesDe(h), ws = inicioSemana(h), we = addDays(ws, 6);
    const ingMes = sum(pagosMes(m)), ingAnt = sum(pagosMes(addMes(m, -1)));
    const gMes = sum(gastosMes(m));
    const varPct = ingAnt ? Math.round((ingMes - ingAnt) / ingAnt * 100) : null;
    const citas = D.citas.filter(c => c.fecha === h && c.estado !== 'cancelada').sort((a, b) => a.hora.localeCompare(b.hora));
    const dias = D.config.ultimoRespaldo ? Math.floor((Date.now() - new Date(D.config.ultimoRespaldo)) / 864e5) : null;
    const hayDatos = D.pagos.length + D.pacientes.length > 0;
    return `
      ${hayDatos && (dias === null || dias >= 7) ? `<div class="aviso">⚠️ ${dias === null ? 'Nunca hiciste un respaldo.' : `Último respaldo hace ${dias} días.`}
        <button class="btn" data-act="respaldar">Respaldar</button></div>` : ''}
      <div class="kpis">
        <div class="kpi grande"><small>Cobrado en ${MESES[+m.slice(5) - 1]}</small><b>${gs(ingMes)}</b>
          ${varPct !== null ? `<span class="var ${varPct >= 0 ? 'pos' : 'neg'}">${varPct >= 0 ? '▲' : '▼'} ${Math.abs(varPct)}% vs mes anterior</span>` : ''}</div>
        <div class="kpi" data-act="caja-ver" data-p="dia"><small>Hoy ›</small><b>${gs(sum(D.pagos.filter(p => p.fecha === h)))}</b></div>
        <div class="kpi" data-act="caja-ver" data-p="semana"><small>Esta semana ›</small><b>${gs(sum(D.pagos.filter(p => p.fecha >= ws && p.fecha <= we)))}</b></div>
        <div class="kpi"><small>Gastos del mes</small><b class="neg">${gs(gMes)}</b></div>
        <div class="kpi"><small>Ganancia del mes</small><b class="${ingMes - gMes >= 0 ? 'pos' : 'neg'}">${gs(ingMes - gMes)}</b></div>
        <button class="kpi" data-act="go" data-t="reportes" style="grid-column:1/-1;border:0;text-align:left">
          <small>Te deben (saldos pendientes) ›</small><b style="color:var(--danger)">${gs(porCobrar())}</b></button>
      </div>
      <h2>Citas de hoy · ${citas.length}</h2>
      ${citas.length ? `<div class="lista">${citas.map(itemCita).join('')}</div>` : `<div class="lista"><div class="vacio">No hay citas para hoy</div></div>`}
      <h2>Acciones rápidas</h2>
      <div class="acciones">
        <button class="btn primary" data-act="nuevo-cobro">💵 Cuota</button>
        <button class="btn" data-act="nueva-cita">📅 Cita</button>
        <button class="btn" data-act="nuevo-gasto">🧾 Gasto</button>
      </div>`;
  },

  agenda() {
    const ws = inicioSemana(S.dia), h = hoy();
    const dias = [...Array(7)].map((_, i) => addDays(ws, i));
    const citas = D.citas.filter(c => c.fecha === S.dia).sort((a, b) => a.hora.localeCompare(b.hora));
    return `
      <div class="barra">
        <button class="mini" data-act="semana" data-n="-7">‹</button>
        <div class="centro">${nomMes(mesDe(S.dia))}</div>
        <button class="mini" data-act="dia" data-f="${h}">Hoy</button>
        <button class="mini" data-act="semana" data-n="7">›</button>
      </div>
      <div class="semana">${dias.map(d => {
        const n = D.citas.filter(c => c.fecha === d && c.estado !== 'cancelada').length;
        return `<button data-act="dia" data-f="${d}" class="${d === S.dia ? 'on' : ''} ${d === h ? 'hoy' : ''}">
          ${DIAS[parseD(d).getDay()]}<b>${+d.slice(8)}</b><i>${n ? n + ' cita' + (n > 1 ? 's' : '') : ''}</i></button>`;
      }).join('')}</div>
      <h2>${diaLargo(S.dia)}</h2>
      ${citas.length ? `<div class="lista">${citas.map(itemCita).join('')}</div>` : `<div class="lista"><div class="vacio">Sin citas este día</div></div>`}
      <button class="fab" data-act="nueva-cita" data-f="${S.dia}" aria-label="Nueva cita">+</button>`;
  },

  cobros() {
    const ing = S.caja === 'ing', f = S.fechaCaja, P = S.periodo;
    const [desde, hasta] = rangoCaja();
    const etiqueta = P === 'dia' ? (f === hoy() ? 'Hoy · ' : '') + diaLargo(f)
      : P === 'semana' ? `Semana ${fF(desde).slice(0, 5)} al ${fF(hasta)}` : nomMes(mesDe(f));
    const lista = (ing ? D.pagos : D.gastos).filter(x => x.fecha >= desde && x.fecha <= hasta)
      .sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.ts || 0) - (a.ts || 0));
    const porDia = lista.reduce((o, x) => (o[x.fecha] = (o[x.fecha] || 0) + x.monto, o), {});
    let html = '', fecha = '';
    for (const x of lista) {
      if (x.fecha !== fecha) { fecha = x.fecha; html += `<div class="grupo"><span>${diaLargo(fecha)}</span><span>${gs(porDia[fecha])}</span></div>`; }
      html += ing
        ? `<button class="item" data-act="ver-pago" data-id="${x.id}"><div class="cuerpo"><div class="t1">${esc(nomP(x.pacienteId))}</div>
            <div class="t2">${esc(x.concepto)}${x.tratamientoId ? ' · cuota' : ''} · ${esc(x.metodo)}</div></div><div class="monto pos">${gs(x.monto)}</div></button>`
        : `<button class="item" data-act="editar-gasto" data-id="${x.id}"><div class="cuerpo"><div class="t1">${esc(x.concepto)}</div>
            <div class="t2">${esc(x.categoria)}</div></div><div class="monto neg">${gs(x.monto)}</div></button>`;
    }
    const nomP2 = { dia: 'este día', semana: 'esta semana', mes: 'este mes' }[P];
    return `
      <div class="seg"><button data-act="caja" data-t="ing" class="${ing ? 'on' : ''}">Ingresos</button>
        <button data-act="caja" data-t="gas" class="${ing ? '' : 'on'}">Gastos</button></div>
      <div class="seg chico">${[['dia', 'Día'], ['semana', 'Semana'], ['mes', 'Mes']].map(([k, t]) =>
        `<button data-act="periodo" data-p="${k}" class="${P === k ? 'on' : ''}">${t}</button>`).join('')}</div>
      <div class="barra"><button class="mini" data-act="mover-caja" data-n="-1">‹</button>
        <label class="centro fecha-btn">${etiqueta} <span class="cal">📅</span><input type="date" id="caja-fecha" value="${f}"></label>
        ${f === hoy() ? '' : '<button class="mini" data-act="caja-hoy">Hoy</button>'}
        <button class="mini" data-act="mover-caja" data-n="1">›</button></div>
      <div class="kpis" style="margin-bottom:12px"><div class="kpi grande" style="${ing ? '' : 'background:#e74c3c'}">
        <small>Total ${ing ? 'cobrado' : 'gastado'} · ${lista.length} movimiento${lista.length === 1 ? '' : 's'}</small><b>${gs(sum(lista))}</b></div></div>
      ${ing ? `<button class="btn primary full" data-act="nuevo-cobro" style="margin:0 0 4px">+ Cobrar cuota</button>`
            : `<button class="btn primary full" data-act="nuevo-gasto" style="margin:0 0 4px">+ Gasto</button>`}
      <div class="lista" style="margin-top:10px">${html || `<div class="vacio">Sin ${ing ? 'cobros' : 'gastos'} ${nomP2}</div>`}</div>`;
  },

  pacientes() {
    return `
      <input class="buscar" id="buscar" placeholder="🔍 Buscar por nombre o teléfono" value="${esc(S.buscar)}" autocomplete="off">
      <div class="lista" id="lista-pac">${listaPac()}</div>
      <button class="fab" data-act="nuevo-pac" aria-label="Nuevo paciente">+</button>`;
  },

  reportes() {
    const m = S.mesRep, P = pagosMes(m), G = gastosMes(m);
    const ing = sum(P), gas = sum(G);
    const meses = [...Array(6)].map((_, i) => addMes(m, i - 5));
    const datos = meses.map(x => ({ m: x, i: sum(pagosMes(x)), g: sum(gastosMes(x)) }));
    const max = Math.max(1, ...datos.map(d => Math.max(d.i, d.g)));
    const agrupar = (arr, k) => Object.entries(arr.reduce((o, x) => (o[x[k]] = (o[x[k]] || 0) + x.monto, o), {})).sort((a, b) => b[1] - a[1]);
    const filas = (pares, total, g) => pares.length ? pares.map(([k, v]) => `<div class="fila-barra ${g ? 'g' : ''}"><div class="top2"><span>${esc(k)}</span>
      <b>${gs(v)}</b></div><div class="track"><div style="width:${Math.round(v / total * 100)}%"></div></div></div>`).join('') : '<div class="vacio">Sin datos</div>';
    const deudores = activos().map(p => ({ p, d: deudaP(p.id) })).filter(x => x.d > 0).sort((a, b) => b.d - a.d);
    return `
      <div class="barra"><button class="mini" data-act="mes-rep" data-n="-1">‹</button>
        <div class="centro">${nomMes(m)}</div><button class="mini" data-act="mes-rep" data-n="1">›</button></div>
      <div class="kpis">
        <div class="kpi"><small>Ingresos</small><b class="pos">${gs(ing)}</b></div>
        <div class="kpi"><small>Gastos</small><b class="neg">${gs(gas)}</b></div>
        <div class="kpi grande"><small>Ganancia del mes</small><b>${gs(ing - gas)}</b></div>
      </div>
      <h2>Últimos 6 meses</h2>
      <div class="chart"><div class="bars">${datos.map(d => `<div class="col ${d.m === m ? 'on' : ''}"><div class="par">
        <div class="b" style="height:${d.i / max * 100}%" title="${gs(d.i)}"></div><div class="b g" style="height:${d.g / max * 100}%" title="${gs(d.g)}"></div></div>
        <div class="lbl">${MESES[+d.m.slice(5) - 1].slice(0, 3)}<br>${corto(d.i)}</div></div>`).join('')}</div>
        <div class="leyenda"><span><i></i>Ingresos</span><span><i class="g"></i>Gastos</span></div></div>
      <h2>Ingresos por tratamiento</h2><div class="lista">${filas(agrupar(P, 'concepto'), ing)}</div>
      <h2>Ingresos por forma de pago</h2><div class="lista">${filas(agrupar(P, 'metodo'), ing)}</div>
      <h2>Gastos por categoría</h2><div class="lista">${filas(agrupar(G, 'categoria'), gas, true)}</div>
      <h2>Te deben · ${gs(porCobrar())}</h2>
      <div class="lista">${deudores.length ? deudores.map(({ p, d }) => `<div class="item"><button class="cuerpo" data-act="ficha" data-id="${p.id}" style="border:0;background:none;text-align:left">
        <div class="t1">${esc(p.nombre)}</div><div class="t2">${esc(p.tel || 'sin teléfono')}</div></button>
        <div class="monto neg">${gs(d)}</div>${waBtn(p.tel, msgDeuda(p), '💬')}</div>`).join('') : '<div class="vacio">Nadie te debe 🎉</div>'}</div>
      <h2>Exportar a Excel</h2>
      <div class="acciones">
        <button class="btn" data-act="csv" data-t="pagos">Cobros</button>
        <button class="btn" data-act="csv" data-t="gastos">Gastos</button>
        <button class="btn" data-act="csv" data-t="saldos">Saldos</button>
      </div><p class="muted">Se exporta el mes seleccionado (saldos: todos los pendientes).</p>`;
  },

  ajustes() {
    const c = D.config;
    return `
      <h2>Respaldo de datos</h2>
      <div class="lista" style="padding:12px 14px">
        <p class="muted">Tus datos viven solo en este celular. Guardá el archivo de respaldo en Drive o mandátelo por WhatsApp.</p>
        <p style="margin:8px 0"><b>Último respaldo:</b> ${c.ultimoRespaldo ? fF(c.ultimoRespaldo.slice(0, 10)) : 'nunca'}</p>
        <div class="acciones" style="grid-template-columns:1fr 1fr">
          <button class="btn primary" data-act="respaldar">Respaldar ahora</button>
          <button class="btn" data-act="restaurar">Restaurar…</button></div>
      </div>
      <h2>Datos del consultorio</h2>
      <form id="f-ajustes" class="lista" style="padding:14px">
        <label>Nombre del consultorio<input name="consultorio" value="${esc(c.consultorio)}" required></label>
        <label>Mensaje de recordatorio de cita
          <textarea name="msgCita">${esc(c.msgCita)}</textarea></label>
        <label>Mensaje de saldo pendiente
          <textarea name="msgDeuda">${esc(c.msgDeuda)}</textarea></label>
        <p class="muted" style="margin:-4px 0 10px">Podés usar {nombre} {fecha} {hora} {saldo} {consultorio}</p>
        <label>PIN para abrir la app (4 a 6 números, vacío = sin PIN)
          <input name="pin" type="password" inputmode="numeric" pattern="\\d{4,6}" maxlength="6" value="${esc(c.pin)}" autocomplete="new-password"></label>
        <button class="btn primary full">Guardar</button>
      </form>
      <h2>Tratamientos y precios</h2>
      <div class="lista">${D.catalogo.slice().sort((a, b) => a.nombre.localeCompare(b.nombre)).map(t => `<button class="item" data-act="editar-cat" data-id="${t.id}">
        <div class="cuerpo"><div class="t1">${esc(t.nombre)}</div></div><div class="monto">${gs(t.precio)}</div></button>`).join('')}</div>
      <button class="btn full" data-act="editar-cat">+ Agregar tratamiento</button>
      <p class="muted" style="text-align:center;margin:22px 0 6px">Consultorio PWA · v8</p>`;
  }
};

function itemCita(c) {
  const p = pac(c.pacienteId);
  return `<div class="item"><span class="hora">${esc(c.hora)}</span>
    <button class="cuerpo" data-act="editar-cita" data-id="${c.id}" style="border:0;background:none;text-align:left">
      <div class="t1">${esc(p?.nombre || '—')}</div><div class="t2">${esc(c.motivo || 'Consulta')} · ${c.dur} min</div></button>
    ${c.estado !== 'pendiente' ? `<span class="chip ${c.estado}">${c.estado}</span>` : waBtn(p?.tel, msgCita(c), '💬')}</div>`;
}

function listaPac() {
  const q = S.buscar.trim().toLowerCase();
  const l = activos().filter(p => !q || p.nombre.toLowerCase().includes(q) || (p.tel || '').includes(q));
  if (!l.length) return `<div class="vacio">${D.pacientes.length ? 'Sin resultados' : 'Todavía no hay pacientes. Tocá + para agregar.'}</div>`;
  return l.map(p => { const d = deudaP(p.id); return `<button class="item" data-act="ficha" data-id="${p.id}">
    <div class="cuerpo"><div class="t1">${esc(p.nombre)}</div><div class="t2">${esc(p.tel || 'sin teléfono')}${p.alergias ? ' · ⚠️ alergias' : ''}</div></div>
    ${d ? `<span class="chip debe">debe ${gs(d)}</span>` : ''}</button>`; }).join('');
}

// ---------- hoja inferior ----------
function hoja(titulo, cuerpo, onSubmit) {
  const sh = $('#sheet');
  sh.innerHTML = `<div class="sh-card"><div class="sh-head">
    ${pila.length ? '<button class="atras" data-act="atras" aria-label="Atrás">‹ Atrás</button>' : ''}
    <h3>${titulo}</h3><button data-act="cerrar" aria-label="Cerrar">✕</button></div>${cuerpo}</div>`;
  sh.classList.add('open');
  sh.firstElementChild.scrollTop = 0;
  const f = sh.querySelector('form');
  if (f && onSubmit) f.onsubmit = async e => {
    e.preventDefault();
    const r = await onSubmit(Object.fromEntries(new FormData(f)), f);
    if (r !== false) volver();
  };
  return sh;
}
// historial de ventanas: cada ventana abierta encima de otra guarda la anterior
let pila = [], hojaActual = null;
function cerrarHoja() { pila = []; hojaActual = null; $('#sheet').classList.remove('open'); $('#sheet').innerHTML = ''; }
function atras() { hojaActual = pila.pop(); hojaActual(); }
// después de guardar/borrar: vuelve a la ventana anterior (actualizada) o cierra
function volver() { render(); if (pila.length) atras(); else cerrarHoja(); }
const ABRE_HOJA = new Set(['nuevo-cobro', 'nuevo-trat', 'editar-trat', 'nuevo-gasto', 'editar-gasto', 'nueva-cita',
  'editar-cita', 'nuevo-pac', 'editar-pac', 'ficha', 'ver-pago', 'editar-cat', 'trat-desde-cobro']);

const campoPac = (p, opc = '') => `<label>Paciente<input name="pac" id="f-pac" list="dl-pac" value="${p ? esc(pacLabel(p)) : ''}"
  placeholder="Buscar o escribir uno nuevo" required autocomplete="off" ${opc}></label>
  <datalist id="dl-pac">${activos().map(x => `<option value="${esc(pacLabel(x))}"></option>`).join('')}</datalist>`;
const campoConcepto = (v = '') => {
  const lista = D.catalogo.slice().sort((a, b) => a.nombre.localeCompare(b.nombre));
  const otro = !!v && !lista.some(c => c.nombre === v);
  return `<label>Tratamiento<select id="f-concepto-sel" required>
      <option value="" disabled ${v ? '' : 'selected'}>Elegí un tratamiento…</option>
      ${lista.map(c => `<option value="${esc(c.nombre)}" ${c.nombre === v ? 'selected' : ''}>${esc(c.nombre)} — ${gs(c.precio)}</option>`).join('')}
      <option value="__otro" ${otro ? 'selected' : ''}>Otro…</option></select></label>
    <label id="f-otro-wrap" ${otro ? '' : 'hidden'}>¿Qué tratamiento?<input id="f-otro" value="${otro ? esc(v) : ''}" autocomplete="off"></label>
    <input type="hidden" name="concepto" id="f-concepto" value="${esc(v)}">`;
};
// conecta el desplegable con el campo oculto "concepto"; onElegir(precio) al elegir uno de la lista
function conectarConcepto(sh, onElegir) {
  const sel = $('#f-concepto-sel', sh), wrap = $('#f-otro-wrap', sh), otro = $('#f-otro', sh), hid = $('#f-concepto', sh);
  sel.addEventListener('change', () => {
    const esOtro = sel.value === '__otro';
    wrap.hidden = !esOtro; otro.required = esOtro;
    hid.value = esOtro ? otro.value.trim() : sel.value;
    if (esOtro) otro.focus(); else onElegir?.(precioDe(sel.value));
  });
  otro.addEventListener('input', () => { hid.value = otro.value.trim(); });
}
const campoMetodo = (v = 'Efectivo') => `<div class="campo">Forma de pago<div class="seg" style="margin:4px 0 0">${METODOS.map(m =>
  `<label><input type="radio" name="metodo" value="${m}" ${m === v ? 'checked' : ''}><span>${m}</span></label>`).join('')}</div></div>`;
const campoMonto = (name, label, v = '', req = true) => `<label>${label}<input name="${name}" id="f-${name}" type="text" inputmode="numeric"
  value="${v ? miles(v) : ''}" ${req ? 'required' : ''} placeholder="0" autocomplete="off"></label>`;
const precioDe = n => D.catalogo.find(c => c.nombre.toLowerCase() === (n || '').trim().toLowerCase())?.precio;

// formatea montos con puntos mientras se escribe
document.addEventListener('input', e => {
  const el = e.target;
  if (el.id === 'caja-fecha') return;
  if (el.id === 'buscar') { S.buscar = el.value; $('#lista-pac').innerHTML = listaPac(); return; }
  if (el.matches?.('input[inputmode=numeric][type=text]')) {
    const d = el.value.replace(/\D/g, ''); el.value = d ? miles(+d) : '';
  }
});

// saltar a una fecha específica en Caja (al confirmar el calendario)
document.addEventListener('change', e => {
  if (e.target.id === 'caja-fecha' && e.target.value) { S.fechaCaja = e.target.value; render(); }
});

// ---------- formularios ----------
function formCobro(pid) {
  const sh = hoja('Cobrar cuota', `<form>
    ${campoPac(pid ? pac(pid) : null)}
    <div id="f-sin-saldo" hidden>
      <p class="aviso" style="display:block">Este paciente no tiene saldos pendientes.<br>Para cobrar una consulta o un tratamiento nuevo, registralo como tratamiento.</p>
      <button type="button" class="btn primary full" id="f-ir-trat" data-act="trat-desde-cobro">🦷 Registrar tratamiento</button>
    </div>
    <div id="f-con-saldo">
      <label>Aplicar a<select name="aplica" id="f-aplica"></select></label>
      ${campoMonto('monto', 'Monto (Gs)')}
      ${campoMetodo()}
      <label>Fecha<input name="fecha" type="date" value="${hoy()}" required></label>
      <button class="btn primary full">Guardar cobro</button>
    </div></form>`, async d => {
      const p = resolverPac(d.pac); if (!p) return false;
      const t = D.tratamientos.find(x => x.id === d.aplica); if (!t) return false;
      const monto = num(d.monto); if (monto <= 0) { alert('Ingresá un monto.'); return false; }
      if (monto > saldoT(t) && !confirm(`El monto supera el saldo (${gs(saldoT(t))}). ¿Guardar igual?`)) return false;
      D.pagos.push({ id: uid(), ts: Date.now(), fecha: d.fecha, pacienteId: p.id, tratamientoId: t.id,
        concepto: t.concepto, monto, metodo: d.metodo || 'Efectivo' });
      await guardar(); toast('Cobro guardado ✓');
    });
  const fPac = $('#f-pac', sh), fAp = $('#f-aplica', sh), fMon = $('#f-monto', sh);
  const actAplica = () => { const t = D.tratamientos.find(x => x.id === fAp.value); if (t) fMon.placeholder = 'Saldo: ' + gs(saldoT(t)); };
  const actPac = () => {
    const p = resolverPac(fPac.value);
    const pend = p ? D.tratamientos.filter(t => t.pacienteId === p.id && saldoT(t) > 0) : [];
    const hay = pend.length > 0;
    fAp.innerHTML = pend.map(t => `<option value="${t.id}">${esc(t.concepto)} — debe ${gs(saldoT(t))}</option>`).join('');
    $('#f-con-saldo', sh).hidden = !hay && !!fPac.value.trim();
    $('#f-sin-saldo', sh).hidden = hay || !fPac.value.trim();
    fMon.required = hay;
    const ir = $('#f-ir-trat', sh); ir.dataset.pid = p?.id || ''; ir.dataset.nombre = fPac.value.trim();
    if (hay) actAplica();
  };
  fPac.addEventListener('input', actPac); fPac.addEventListener('change', actPac);
  fAp.addEventListener('change', actAplica);
  actPac();
}

function formTrat(pid, t, nombre) {
  const nuevo = !t;
  const sh = hoja(nuevo ? 'Nuevo tratamiento' : 'Editar tratamiento', `<form>
    ${nuevo ? campoPac(pid ? pac(pid) : nombre ? { nombre } : null) : `<p class="dato"><span>Paciente</span><b>${esc(nomP(t.pacienteId))}</b></p><br>`}
    ${campoConcepto(t?.concepto)}
    ${campoMonto('total', 'Costo total (Gs)', t?.total)}
    ${nuevo ? `${campoMonto('entrega', 'Entrega inicial (opcional)', '', false)}${campoMetodo()}` :
      `<p class="dato"><span>Pagado</span><b class="pos">${gs(pagadoT(t))}</b></p><p class="dato"><span>Saldo</span><b class="neg">${gs(saldoT(t))}</b></p><br>`}
    <label>Fecha<input name="fecha" type="date" value="${t?.fecha || hoy()}" required></label>
    <label>Notas<textarea name="notas" placeholder="Ej: pieza 45, 10 cuotas mensuales">${esc(t?.notas)}</textarea></label>
    <button class="btn primary full">Guardar</button>
    ${nuevo ? '' : `<button type="button" class="btn danger full" data-act="borrar-trat" data-id="${t.id}">Borrar tratamiento</button>`}
    </form>`, async d => {
      if (!d.concepto.trim()) { alert('Elegí el tratamiento.'); return false; }
      const total = num(d.total); if (total <= 0) { alert('Ingresá el costo total.'); return false; }
      if (nuevo) {
        const p = asegurarPac(d.pac); if (!p) return false;
        const entrega = num(d.entrega);
        if (entrega > total) { alert('La entrega no puede superar el total.'); return false; }
        const nt = { id: uid(), ts: Date.now(), pacienteId: p.id, concepto: d.concepto.trim(), total, fecha: d.fecha, notas: d.notas.trim() };
        D.tratamientos.push(nt);
        if (entrega > 0) D.pagos.push({ id: uid(), ts: Date.now(), fecha: d.fecha, pacienteId: p.id, tratamientoId: nt.id, concepto: nt.concepto, monto: entrega, metodo: d.metodo || 'Efectivo' });
      } else {
        if (total < pagadoT(t) && !confirm('El total es menor a lo ya pagado. ¿Guardar igual?')) return false;
        Object.assign(t, { concepto: d.concepto.trim(), total, fecha: d.fecha, notas: d.notas.trim() });
        D.pagos.filter(p => p.tratamientoId === t.id).forEach(p => p.concepto = t.concepto);
      }
      await guardar(); toast(nuevo && num(d.entrega) >= total ? 'Tratamiento cobrado ✓' : 'Tratamiento guardado ✓');
    });
  if (nuevo) {
    const ft = $('#f-total', sh);
    conectarConcepto(sh, pr => { if (pr) ft.value = miles(pr); });
  } else conectarConcepto(sh);
}

function formGasto(g) {
  hoja(g ? 'Editar gasto' : 'Nuevo gasto', `<form>
    <label>Concepto<input name="concepto" value="${esc(g?.concepto)}" placeholder="Ej: resinas, anestesia, guantes" required></label>
    <label>Categoría<select name="categoria">${CATEG_GASTO.map(c => `<option ${c === (g?.categoria || 'Materiales') ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
    ${campoMonto('monto', 'Monto (Gs)', g?.monto)}
    <label>Fecha<input name="fecha" type="date" value="${g?.fecha || hoy()}" required></label>
    <button class="btn primary full">Guardar gasto</button>
    ${g ? `<button type="button" class="btn danger full" data-act="borrar-gasto" data-id="${g.id}">Borrar gasto</button>` : ''}</form>`, async d => {
      const monto = num(d.monto); if (monto <= 0) { alert('Ingresá un monto.'); return false; }
      const datos = { concepto: d.concepto.trim(), categoria: d.categoria, monto, fecha: d.fecha };
      if (g) Object.assign(g, datos); else D.gastos.push({ id: uid(), ts: Date.now(), ...datos });
      await guardar(); toast('Gasto guardado ✓');
    });
}

function formCita(c, preset = {}) {
  const p0 = c ? pac(c.pacienteId) : preset.pid ? pac(preset.pid) : null;
  const sh = hoja(c ? 'Editar cita' : 'Nueva cita', `<form>
    ${campoPac(p0)}
    <div class="dos"><label>Fecha<input name="fecha" type="date" value="${c?.fecha || preset.fecha || hoy()}" required></label>
      <label>Hora<input name="hora" type="time" value="${c?.hora || '09:00'}" step="300" required></label></div>
    <div class="dos"><label>Duración<select name="dur">${[15, 30, 45, 60, 90, 120].map(m => `<option value="${m}" ${m === (c?.dur || 30) ? 'selected' : ''}>${m} min</option>`).join('')}</select></label>
      <label>Motivo<input name="motivo" list="dl-cat" value="${esc(c?.motivo)}" placeholder="Consulta"></label></div>
    <datalist id="dl-cat">${D.catalogo.map(x => `<option value="${esc(x.nombre)}"></option>`).join('')}</datalist>
    ${c ? `<div class="campo">Estado<div class="seg" style="margin:4px 0 0">${['pendiente', 'atendida', 'faltó', 'cancelada'].map(e =>
      `<label><input type="radio" name="estado" value="${e}" ${e === c.estado ? 'checked' : ''}><span>${e[0].toUpperCase() + e.slice(1)}</span></label>`).join('')}</div></div>` : ''}
    <button class="btn primary full">Guardar cita</button>
    ${c ? `${waBtn(p0?.tel, msgCita(c), '💬 Enviar recordatorio', 'btn wa full')}
      <button type="button" class="btn full" data-act="nuevo-trat" data-pid="${c.pacienteId}">🦷 Registrar tratamiento</button>
      <button type="button" class="btn danger full" data-act="borrar-cita" data-id="${c.id}">Borrar cita</button>` : ''}
    </form>`, async d => {
      const p = asegurarPac(d.pac); if (!p) return false;
      const dur = +d.dur, ini = aMin(d.hora);
      const choque = D.citas.find(x => x.id !== c?.id && x.fecha === d.fecha && x.estado !== 'cancelada'
        && aMin(x.hora) < ini + dur && ini < aMin(x.hora) + x.dur);
      if (choque && !confirm(`Se superpone con la cita de ${nomP(choque.pacienteId)} a las ${choque.hora}. ¿Guardar igual?`)) return false;
      const datos = { pacienteId: p.id, fecha: d.fecha, hora: d.hora, dur, motivo: d.motivo.trim() };
      let cita = c;
      if (c) Object.assign(c, datos, { estado: d.estado || c.estado });
      else { cita = { id: uid(), estado: 'pendiente', ...datos }; D.citas.push(cita); }
      await guardar();
      if (c) { toast('Cita actualizada ✓'); return; }
      // cita nueva: ofrecer avisar por WhatsApp
      S.dia = cita.fecha; render();
      hoja('Cita agendada', `<div class="ok-panel"><div class="big">✅</div>
        <p><b>${esc(p.nombre)}</b><br>${diaLargo(cita.fecha)} · ${cita.hora}</p></div>
        ${waBtn(p.tel, msgCita(cita), '💬 Avisar por WhatsApp', 'btn wa full')}
        <button class="btn full" data-act="volver">Listo</button>`);
      return false;
    });
  if (!c) return sh;
}

function formPac(p) {
  hoja(p ? 'Editar paciente' : 'Nuevo paciente', `<form>
    <label>Nombre y apellido<input name="nombre" value="${esc(p?.nombre)}" required></label>
    <label>Teléfono (WhatsApp)<input name="tel" type="tel" inputmode="tel" value="${esc(p?.tel)}" placeholder="0981 123 456"></label>
    <label>Alergias / condiciones<input name="alergias" value="${esc(p?.alergias)}" placeholder="Ej: penicilina, hipertensión"></label>
    <label>Notas<textarea name="notas">${esc(p?.notas)}</textarea></label>
    <button class="btn primary full">Guardar</button>
    ${p ? `<button type="button" class="btn danger full" data-act="desactivar-pac" data-id="${p.id}">Quitar de la lista</button>` : ''}</form>`, async d => {
      const datos = { nombre: d.nombre.trim(), tel: d.tel.trim(), alergias: d.alergias.trim(), notas: d.notas.trim() };
      const dup = D.pacientes.find(x => x.id !== p?.id && x.activo !== false && x.nombre.toLowerCase() === datos.nombre.toLowerCase());
      if (dup && !confirm(`Ya existe un paciente llamado "${dup.nombre}". ¿Guardar igual?`)) return false;
      if (p) Object.assign(p, datos); else D.pacientes.push({ id: uid(), activo: true, creado: hoy(), ...datos });
      await guardar(); toast('Paciente guardado ✓');
    });
}

function ficha(id) {
  const p = pac(id); if (!p) return;
  const recientes = (a, b) => b.fecha.localeCompare(a.fecha) || (b.ts || 0) - (a.ts || 0);
  const trats = D.tratamientos.filter(t => t.pacienteId === id).sort(recientes);
  const pagos = D.pagos.filter(x => x.pacienteId === id).sort(recientes);
  const citas = D.citas.filter(c => c.pacienteId === id).sort((a, b) => b.fecha.localeCompare(a.fecha) || b.hora.localeCompare(a.hora));
  const deuda = deudaP(id);
  hoja(esc(p.nombre), `
    ${p.alergias ? `<div class="alerta">⚠️ ${esc(p.alergias)}</div>` : ''}
    <p class="dato"><span>Teléfono</span><b>${esc(p.tel || '—')}</b></p>
    ${p.notas ? `<p class="dato"><span>Notas</span><b style="text-align:right">${esc(p.notas)}</b></p>` : ''}
    <p class="dato"><span>Total pagado</span><b class="pos">${gs(sum(pagos))}</b></p>
    <p class="dato"><span>Saldo pendiente</span><b class="${deuda ? 'neg' : ''}">${gs(deuda)}</b></p>
    <div class="acciones" style="margin-top:12px">
      ${waBtn(p.tel, deuda ? msgDeuda(p) : `Hola ${primerNombre(p.nombre)}, `, '💬 WhatsApp', 'btn wa')}
      <button class="btn" data-act="nueva-cita" data-pid="${id}">📅 Cita</button>
      <button class="btn" data-act="nuevo-cobro" data-pid="${id}">💵 Cuota</button>
      <button class="btn primary" data-act="nuevo-trat" data-pid="${id}">🦷 Tratamiento</button>
      <button class="btn" data-act="editar-pac" data-id="${id}" style="grid-column:span 2">✏️ Editar datos</button>
    </div>
    <h2>Tratamientos</h2>
    <div class="lista">${trats.length ? trats.map(t => { const s = saldoT(t); return `<button class="item" data-act="editar-trat" data-id="${t.id}">
      <div class="cuerpo"><div class="t1">${esc(t.concepto)}</div><div class="t2">${fF(t.fecha)} · total ${gs(t.total)} · pagado ${gs(pagadoT(t))}</div></div>
      ${s ? `<span class="chip debe">debe ${gs(s)}</span>` : '<span class="chip">pagado</span>'}</button>`; }).join('') : '<div class="vacio">Sin tratamientos</div>'}</div>
    <h2>Pagos</h2>
    <div class="lista">${pagos.length ? pagos.map(x => `<button class="item" data-act="ver-pago" data-id="${x.id}"><div class="cuerpo">
      <div class="t1">${esc(x.concepto)}</div><div class="t2">${fF(x.fecha)} · ${esc(x.metodo)}</div></div><div class="monto pos">${gs(x.monto)}</div></button>`).join('') : '<div class="vacio">Sin pagos</div>'}</div>
    <h2>Citas</h2>
    <div class="lista">${citas.length ? citas.slice(0, 15).map(c => `<button class="item" data-act="editar-cita" data-id="${c.id}"><div class="cuerpo">
      <div class="t1">${diaLargo(c.fecha)} · ${c.hora}</div><div class="t2">${esc(c.motivo || 'Consulta')}</div></div><span class="chip ${c.estado}">${c.estado}</span></button>`).join('') : '<div class="vacio">Sin citas</div>'}</div>`);
}

function verPago(id) {
  const x = D.pagos.find(p => p.id === id); if (!x) return;
  hoja('Detalle del cobro', `
    <p class="dato"><span>Paciente</span><b>${esc(nomP(x.pacienteId))}</b></p>
    <p class="dato"><span>Concepto</span><b>${esc(x.concepto)}${x.tratamientoId ? ' (cuota)' : ''}</b></p>
    <p class="dato"><span>Monto</span><b class="pos">${gs(x.monto)}</b></p>
    <p class="dato"><span>Forma de pago</span><b>${esc(x.metodo)}</b></p>
    <p class="dato"><span>Fecha</span><b>${diaLargo(x.fecha)}</b></p>
    <button class="btn full" data-act="ficha" data-id="${x.pacienteId}">Ver ficha del paciente</button>
    <button class="btn danger full" data-act="borrar-pago" data-id="${x.id}">Borrar cobro</button>`);
}

function formCat(t) {
  hoja(t ? 'Editar tratamiento' : 'Nuevo tratamiento', `<form>
    <label>Nombre<input name="nombre" value="${esc(t?.nombre)}" required></label>
    ${campoMonto('precio', 'Precio sugerido (Gs)', t?.precio)}
    <button class="btn primary full">Guardar</button>
    ${t ? `<button type="button" class="btn danger full" data-act="borrar-cat" data-id="${t.id}">Quitar de la lista</button>` : ''}</form>`, async d => {
      const datos = { nombre: d.nombre.trim(), precio: num(d.precio) };
      if (t) Object.assign(t, datos); else D.catalogo.push({ id: uid(), ...datos });
      await guardar(); toast('Guardado ✓');
    });
}

// ---------- respaldo / exportar ----------
function descargar(nombre, contenido, tipo) {
  const blob = new Blob([contenido], { type: tipo });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombre;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return blob;
}
async function respaldar() {
  const nombre = `respaldo-consultorio-${hoy()}.json`;
  const txt = JSON.stringify({ app: 'odontologia-movil', version: 1, fecha: new Date().toISOString(), datos: D });
  const file = new File([txt], nombre, { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: 'Respaldo consultorio' });
    else descargar(nombre, txt, 'application/json');
  } catch (e) { if (e.name === 'AbortError') return; descargar(nombre, txt, 'application/json'); }
  D.config.ultimoRespaldo = new Date().toISOString(); await guardar(); render(); toast('Respaldo generado ✓');
}
$('#file-restore').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    const datos = j.datos || j;
    if (!Array.isArray(datos.pacientes) || !Array.isArray(datos.pagos)) throw new Error('El archivo no es un respaldo válido.');
    if (!confirm(`Respaldo del ${j.fecha ? fF(j.fecha.slice(0, 10)) : '?'} con ${datos.pacientes.length} pacientes y ${datos.pagos.length} cobros.\n\nEsto REEMPLAZA todos los datos actuales. ¿Continuar?`)) return;
    const base = VACIO();
    D = { ...base, ...datos, config: { ...base.config, ...datos.config } };
    await guardar(); render(); toast('Datos restaurados ✓');
  } catch (err) { alert('No se pudo restaurar: ' + err.message); }
});

function csv(tipo) {
  const celda = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const m = S.mesRep; let filas, nombre;
  if (tipo === 'pagos') { filas = [['Fecha', 'Paciente', 'Concepto', 'Tipo', 'Forma de pago', 'Monto'], ...pagosMes(m).sort((a, b) => a.fecha.localeCompare(b.fecha))
      .map(x => [fF(x.fecha), nomP(x.pacienteId), x.concepto, x.tratamientoId ? 'Cuota' : 'Suelto', x.metodo, x.monto])]; nombre = `cobros-${m}.csv`; }
  else if (tipo === 'gastos') { filas = [['Fecha', 'Concepto', 'Categoría', 'Monto'], ...gastosMes(m).sort((a, b) => a.fecha.localeCompare(b.fecha))
      .map(x => [fF(x.fecha), x.concepto, x.categoria, x.monto])]; nombre = `gastos-${m}.csv`; }
  else { filas = [['Paciente', 'Teléfono', 'Tratamiento', 'Fecha', 'Total', 'Pagado', 'Saldo'], ...D.tratamientos.filter(t => saldoT(t) > 0)
      .map(t => [nomP(t.pacienteId), pac(t.pacienteId)?.tel, t.concepto, fF(t.fecha), t.total, pagadoT(t), saldoT(t)])]; nombre = `saldos-${hoy()}.csv`; }
  descargar(nombre, '﻿' + filas.map(f => f.map(celda).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
}

// ---------- acciones (clicks) ----------
const A = {
  'go': d => { S.tab = d.t; cerrarHoja(); render(); window.scrollTo(0, 0); },
  'cerrar': () => cerrarHoja(),
  'atras': () => atras(),
  'volver': () => volver(),
  'sin-tel': () => alert('Este paciente no tiene teléfono cargado.'),
  'nuevo-cobro': d => formCobro(d.pid),
  'nuevo-trat': d => formTrat(d.pid),
  'trat-desde-cobro': d => formTrat(d.pid, null, d.pid ? '' : d.nombre),
  'editar-trat': d => formTrat(null, D.tratamientos.find(t => t.id === d.id)),
  'nuevo-gasto': () => formGasto(),
  'editar-gasto': d => formGasto(D.gastos.find(g => g.id === d.id)),
  'nueva-cita': d => formCita(null, { fecha: d.f, pid: d.pid }),
  'editar-cita': d => formCita(D.citas.find(c => c.id === d.id)),
  'nuevo-pac': () => formPac(),
  'editar-pac': d => formPac(pac(d.id)),
  'ficha': d => ficha(d.id),
  'ver-pago': d => verPago(d.id),
  'editar-cat': d => formCat(d.id ? D.catalogo.find(c => c.id === d.id) : null),
  'dia': d => { S.dia = d.f; render(); },
  'semana': d => { S.dia = addDays(S.dia, +d.n); render(); },
  'caja': d => { S.caja = d.t; render(); },
  'periodo': d => { S.periodo = d.p; render(); },
  'caja-hoy': () => { S.fechaCaja = hoy(); render(); },
  'caja-ver': d => { S.tab = 'cobros'; S.caja = 'ing'; S.periodo = d.p; S.fechaCaja = hoy(); render(); window.scrollTo(0, 0); },
  'mover-caja': d => {
    const n = +d.n, f = S.fechaCaja;
    S.fechaCaja = S.periodo === 'dia' ? addDays(f, n) : S.periodo === 'semana' ? addDays(f, 7 * n) : addMes(mesDe(f), n) + '-01';
    render();
  },
  'mes-rep': d => { S.mesRep = addMes(S.mesRep, +d.n); render(); },
  'csv': d => csv(d.t),
  'respaldar': () => respaldar(),
  'restaurar': () => $('#file-restore').click(),
  'borrar-pago': async d => {
    if (!confirm('¿Borrar este cobro? No se puede deshacer.')) return;
    D.pagos = D.pagos.filter(p => p.id !== d.id); await guardar(); volver(); toast('Cobro borrado');
  },
  'borrar-gasto': async d => {
    if (!confirm('¿Borrar este gasto?')) return;
    D.gastos = D.gastos.filter(g => g.id !== d.id); await guardar(); volver(); toast('Gasto borrado');
  },
  'borrar-trat': async d => {
    if (D.pagos.some(p => p.tratamientoId === d.id)) { alert('Este tratamiento tiene pagos. Borrá primero sus pagos.'); return; }
    if (!confirm('¿Borrar este tratamiento?')) return;
    D.tratamientos = D.tratamientos.filter(t => t.id !== d.id); await guardar(); volver(); toast('Tratamiento borrado');
  },
  'borrar-cita': async d => {
    if (!confirm('¿Borrar esta cita?')) return;
    D.citas = D.citas.filter(c => c.id !== d.id); await guardar(); volver(); toast('Cita borrada');
  },
  'desactivar-pac': async d => {
    if (!confirm('El paciente deja de aparecer en la lista (sus pagos y saldos se conservan). ¿Continuar?')) return;
    pac(d.id).activo = false; await guardar(); volver(); toast('Paciente quitado');
  },
  'borrar-cat': async d => {
    D.catalogo = D.catalogo.filter(c => c.id !== d.id); await guardar(); volver();
  }
};
document.addEventListener('click', e => {
  if (e.target.id === 'sheet') return cerrarHoja();
  const el = e.target.closest('[data-act]'); if (!el) return;
  const act = el.dataset.act, f = A[act]; if (!f) return;
  e.preventDefault();
  const ds = { ...el.dataset };
  if (ABRE_HOJA.has(act)) {
    const abierta = $('#sheet').classList.contains('open');
    if (abierta && hojaActual) pila.push(hojaActual); else pila = [];
    hojaActual = () => f(ds);
  }
  f(ds, el);
});
document.addEventListener('submit', async e => {
  if (e.target.id !== 'f-ajustes') return;
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target));
  if (d.pin && !/^\d{4,6}$/.test(d.pin)) { alert('El PIN debe tener de 4 a 6 números.'); return; }
  Object.assign(D.config, { consultorio: d.consultorio.trim(), msgCita: d.msgCita, msgDeuda: d.msgDeuda, pin: d.pin });
  await guardar(); render(); toast('Ajustes guardados ✓');
});

// ---------- arranque ----------
async function iniciar() {
  try { await idb.open(); D = await idb.get('db'); }
  catch (e) { alert('Error al abrir la base de datos: ' + e.message); return; }
  if (!D) { D = VACIO(); await guardar(); }
  const base = VACIO(); D.config = { ...base.config, ...D.config };
  for (const k of ['pacientes', 'tratamientos', 'pagos', 'gastos', 'citas', 'catalogo']) D[k] ||= [];
  navigator.storage?.persist?.(); // pide al navegador no borrar los datos
  if (D.config.pin) {
    const lock = $('#lock'), inp = $('#pin'); lock.hidden = false; inp.focus();
    inp.addEventListener('input', () => {
      if (inp.value === D.config.pin) { lock.hidden = true; inp.value = ''; }
      else if (inp.value.length >= D.config.pin.length) { inp.value = ''; inp.style.outline = '3px solid #e74c3c'; setTimeout(() => inp.style.outline = '', 600); }
    });
  }
  render();
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');
iniciar();
