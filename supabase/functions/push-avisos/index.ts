// SM CACAO · push-avisos
// Manda avisos al celular del dueño (Web Push) cuando la base registra algo en la tabla avisos_app.
//  - POST {accion:'clave'}             → devuelve la clave pública para suscribirse (la pide la app).
//  - POST {accion:'prueba'} (con sesión) → manda un aviso de prueba a los celulares de ese usuario.
//  - POST {aviso_id} + x-push-secreto  → lo llama la base (trigger) para mandar un aviso.
// Las claves VAPID se crean solas la primera vez y se guardan en config_push (solo la ve el servidor).
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const URL_SB = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL_SB, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-push-secreto", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const m = (v: unknown) => "$" + Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const lb = (v: unknown) => Number(v || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });

async function config() {
  const { data } = await admin.from("config_push").select("*").eq("id", 1).maybeSingle();
  if (data?.vapid_publica && data?.vapid_privada) return data;
  const k = webpush.generateVAPIDKeys();
  const { data: nuevo, error } = await admin.from("config_push").update({ vapid_publica: k.publicKey, vapid_privada: k.privateKey }).eq("id", 1).select("*").single();
  if (error) throw error;
  return nuevo;
}

// ---- precio del día (igual que la app) ----
function precioDia(pc: any, n: any) {
  const k = n.tipo === "baba" ? "baba_lb" : n.tipo === "semi_seco" ? "semi_seco_lb" : "seco_lb";
  const [min, max] = n.tipo === "baba" ? [0.1, 3] : [0.3, 6];
  const ok = (v: number) => (v >= min && v <= max ? v : 0);
  const h = (Array.isArray(pc?.historial) ? pc.historial : []).filter((x: any) => x.fecha <= n.fecha).pop();
  if (h) return ok(Number(h[k]) || 0);
  const desde = pc?.actualizado_en ? new Date(new Date(pc.actualizado_en).getTime() - 5 * 3600000).toISOString().slice(0, 10) : null;
  return desde && n.fecha >= desde ? ok(Number(pc?.[k]) || 0) : 0;
}
function pagoDeMas(pc: any, n: any) {
  const dia = precioDia(pc, n); if (!(dia > 0)) return 0;
  const obs = n.observacion || "";
  const te = obs.match(/tacho entero: (\d+) × \$(\d+(?:\.\d+)?)/i);
  if (te) {
    let extra = (Number(te[2]) - dia * 50) * Number(te[1]);
    const mx = obs.match(/\+ (\d+) por libra a \$([\d.]+)\/lb/);
    if (mx) extra += (Number(mx[2]) - dia) * (Array.isArray(n.pesadas) ? n.pesadas : []).filter((x: any) => x.tacho === false).reduce((t: number, x: any) => t + Number(x.bruto) - Number(x.tara || 0), 0);
    return Math.round(extra * 100) / 100;
  }
  const tag = obs.match(/\[precio:([\d.]+)\|(\w+)\]/);
  const pLb = tag ? Number(tag[1]) / (tag[2] === "tacho" ? 50 : tag[2] === "qq" ? 100 : 1) : Number(n.precio_lb);
  return Math.round((pLb - dia) * Number(n.libras_netas) * 100) / 100;
}
const TIPO: Record<string, string> = { baba: "baba", semi_seco: "semi seco", seco: "seco" };

// Arma el texto del aviso según su tipo.
async function armar(av: any): Promise<{ title: string; body: string; url: string; tag: string } | null> {
  if (av.tipo === "nota") {
    const { data: n } = await admin.from("notas_compra").select("*").eq("id", av.referencia_id).maybeSingle();
    if (!n || n.estado !== "pendiente") return null;
    const { data: p } = await admin.from("perfiles").select("nombre,email").eq("id", n.comprador_id).maybeSingle();
    const { data: ne } = await admin.from("negocio_estado").select("estado").eq("empresa_id", n.empresa_id).eq("negocio_codigo", "SM-CACAO").maybeSingle();
    const extra = pagoDeMas(ne?.estado?.precios_campo || {}, n);
    const quien = (p?.nombre || p?.email || "Un trabajador").split("@")[0];
    return extra > 1
      ? { title: `⚠️ Nota N° ${n.numero}: pagó ${m(extra)} de más`, body: `${quien} · ${lb(n.libras_netas)} lb de ${TIPO[n.tipo] || n.tipo} · ${m(n.total)}. Pagó más que el precio del día. Revísala antes de aprobar.`, url: "./index.html?app=1#notas_campo", tag: "nota-" + n.id }
      : { title: `📝 Nota N° ${n.numero} por aprobar`, body: `${quien} · ${lb(n.libras_netas)} lb de ${TIPO[n.tipo] || n.tipo} · ${m(n.total)}${n.proveedor_nombre ? " · " + n.proveedor_nombre : ""}`, url: "./index.html?app=1#notas_campo", tag: "nota-" + n.id };
  }
  if (av.tipo === "venta") {
    const { data: v } = await admin.from("ventas").select("total,cobrado,saldo,notas,clientes(nombre),detalle_ventas(cantidad)").eq("id", av.referencia_id).maybeSingle();
    if (!v) return null;
    const lbs = (v.detalle_ventas || []).reduce((t: number, d: any) => t + Number(d.cantidad || 0), 0);
    return { title: `🚚 Venta de ${m(v.total)}`, body: `${(v as any).clientes?.nombre || "Cliente"} · ${lb(lbs)} lb (${(lbs / 100).toFixed(2)} qq) · cobrado ${m(v.cobrado)}${Number(v.saldo) > 0.004 ? ` · debe ${m(v.saldo)}` : ""}`, url: "./index.html?app=1#ventas", tag: "venta-" + av.referencia_id };
  }
  if (av.tipo === "cobro") {
    const { data: c } = await admin.from("movimientos_caja").select("monto,concepto").eq("id", av.referencia_id).maybeSingle();
    if (!c) return null;
    return { title: `💵 Cobro de ${m(c.monto)}`, body: c.concepto || "Abono de un cliente", url: "./index.html?app=1#cxc", tag: "cobro-" + av.referencia_id };
  }
  return { title: av.titulo || "SM CACAO", body: av.cuerpo || "", url: av.url || "./oficina.html", tag: "agente-" + av.id };
}

async function enviar(empresa_id: string, usuario_id: string | null, msg: { title: string; body: string; url: string; tag: string }) {
  const cfg = await config();
  webpush.setVapidDetails("mailto:" + (cfg.contacto || "avisos@smcacao.app"), cfg.vapid_publica, cfg.vapid_privada);
  let q = admin.from("push_suscripciones").select("*").eq("empresa_id", empresa_id);
  if (usuario_id) q = q.eq("usuario_id", usuario_id);
  const { data: subs } = await q;
  let ok = 0;
  for (const s of subs || []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: 86400 });
      ok++;
    } catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410) await admin.from("push_suscripciones").delete().eq("id", s.id); // celular ya no existe
    }
  }
  return ok;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const b = await req.json().catch(() => ({}));
    if (b.accion === "clave") return json({ clave: (await config()).vapid_publica });

    if (b.accion === "prueba") {
      const jwt = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
      const { data: u } = await admin.auth.getUser(jwt);
      if (!u?.user) return json({ error: "Sin sesión" }, 401);
      const { data: p } = await admin.from("perfiles").select("empresa_id").eq("id", u.user.id).maybeSingle();
      const n = await enviar(p?.empresa_id, u.user.id, { title: "🔔 Avisos activados", body: "Así te llegarán los avisos de SM CACAO a este celular.", url: "./index.html?app=1", tag: "prueba" });
      return json({ enviados: n });
    }

    if (b.aviso_id) {
      const cfg = await config();
      if (req.headers.get("x-push-secreto") !== cfg.secreto) return json({ error: "No autorizado" }, 401);
      const { data: av } = await admin.from("avisos_app").select("*").eq("id", b.aviso_id).maybeSingle();
      if (!av || av.enviado_en) return json({ ok: true, omitido: true });
      const msg = await armar(av);
      const n = msg ? await enviar(av.empresa_id, null, msg) : 0;
      await admin.from("avisos_app").update({ enviado_en: new Date().toISOString(), enviados: n, titulo: av.titulo || msg?.title, cuerpo: av.cuerpo || msg?.body }).eq("id", av.id);
      return json({ ok: true, enviados: n });
    }
    return json({ error: "Pedido no válido" }, 400);
  } catch (e: any) {
    return json({ error: String(e?.message || e) }, 500);
  }
});
