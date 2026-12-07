// Facturación electrónica mediante Nubefact (PSE/OSE autorizado por SUNAT).
// Sin NUBEFACT_URL y NUBEFACT_TOKEN los comprobantes quedan en "sin_envio" (modo demostración).
// Valida el formato con tu cuenta DEMO de Nubefact antes de usarlo en producción.
const { round2 } = require('./errors');

const URL = process.env.NUBEFACT_URL;
const TOKEN = process.env.NUBEFACT_TOKEN;
const enabled = Boolean(URL && TOKEN);

function desglosarIGV(total, igvPct) {
  const op = round2(total / (1 + igvPct / 100));
  return { op_gravada: op, igv: round2(total - op) };
}

const tipoDocCliente = (tipo) => ({ RUC: '6', DNI: '1', CE: '4' }[tipo] || '-');
const TIPO_CPE = { factura: 1, boleta: 2, nota_credito: 3 };
const UNIDAD = { UND: 'NIU', KG: 'KGM', LT: 'LTR' };

function fechaDDMMYYYY(d = new Date()) {
  return new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: '2-digit', year: 'numeric' })
    .format(d).replace(/\//g, '-');
}

/**
 * comp: { tipo ('boleta'|'factura'|'nota_credito'), serie, numero, op_gravada, igv, total, cliente_* }
 * items: líneas de venta_detalle (descripcion, codigo, cantidad, subtotal, unidad)
 * extra: campos adicionales (p. ej. documento que modifica para notas de crédito)
 */
function construirPayload(comp, items, igvPct, extra = {}) {
  const k = 1 + Number(igvPct) / 100;
  return {
    operacion: 'generar_comprobante',
    tipo_de_comprobante: TIPO_CPE[comp.tipo],
    serie: comp.serie,
    numero: comp.numero,
    sunat_transaction: 1,
    cliente_tipo_de_documento: tipoDocCliente(comp.cliente_tipo_doc),
    cliente_numero_de_documento: comp.cliente_doc || '-',
    cliente_denominacion: comp.cliente_nombre || 'CLIENTES VARIOS',
    cliente_direccion: comp.cliente_direccion || '',
    cliente_email: '',
    fecha_de_emision: fechaDDMMYYYY(),
    moneda: 1,
    porcentaje_de_igv: Number(igvPct),
    total_gravada: Number(comp.op_gravada),
    total_igv: Number(comp.igv),
    total: Number(comp.total),
    enviar_automaticamente_a_la_sunat: true,
    enviar_automaticamente_al_cliente: false,
    formato_de_pdf: 'TICKET',
    ...extra,
    // Precio unitario efectivo (ya con promociones/descuentos aplicados)
    items: items.map((it) => {
      const cant = Number(it.cantidad);
      const totalItem = round2(it.subtotal);
      const precio = totalItem / cant;
      const valor = precio / k;
      const subtotal = round2(totalItem / k);
      return {
        unidad_de_medida: it.presentacion_id ? 'NIU' : UNIDAD[it.unidad] || 'NIU',
        codigo: it.codigo,
        descripcion: it.descripcion,
        cantidad: cant,
        valor_unitario: Number(valor.toFixed(10)),
        precio_unitario: Number(precio.toFixed(10)),
        subtotal,
        tipo_de_igv: 1,
        igv: round2(totalItem - subtotal),
        total: totalItem,
        anticipo_regularizacion: false,
      };
    }),
  };
}

async function enviarPayload(payload) {
  if (!enabled) return { estado: 'sin_envio', enlace_pdf: null, respuesta: { info: 'Facturación electrónica no configurada (modo demostración)' } };
  try {
    const res = await fetch(URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Token token="${TOKEN}"` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.errors) return { estado: 'rechazado', enlace_pdf: null, respuesta: data };
    return { estado: data.aceptada_por_sunat ? 'aceptado' : 'enviado', enlace_pdf: data.enlace_del_pdf || null, respuesta: data };
  } catch (err) {
    return { estado: 'error', enlace_pdf: null, respuesta: { error: err.message } };
  }
}

const enviar = (comp, items, igvPct) => enviarPayload(construirPayload(comp, items, igvPct));

// Nota de crédito tipo 01: "Anulación de la operación"
function enviarNotaCredito(nc, comp, items, igvPct) {
  return enviarPayload(construirPayload(
    { ...nc, tipo: 'nota_credito', cliente_tipo_doc: comp.cliente_tipo_doc, cliente_doc: comp.cliente_doc, cliente_nombre: comp.cliente_nombre, cliente_direccion: comp.cliente_direccion },
    items, igvPct,
    {
      documento_que_se_modifica_tipo: TIPO_CPE[comp.tipo],
      documento_que_se_modifica_serie: comp.serie,
      documento_que_se_modifica_numero: comp.numero,
      tipo_de_nota_de_credito: 1,
      observaciones: nc.motivo,
    }
  ));
}

module.exports = { enabled, desglosarIGV, enviar, enviarNotaCredito, construirPayload };
