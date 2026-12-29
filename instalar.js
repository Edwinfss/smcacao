/* Botón "Instalar app" para SM CACAO y la Oficina.
   - Android / Chrome / Edge: usa el aviso de instalación del navegador.
   - iPhone / iPad (Safari): explica "Compartir → Agregar a inicio" (Apple no deja instalar con un botón).
   - Si ya está instalada (abierta como app), no muestra nada. */
(function () {
  const yaInstalada = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  if (yaInstalada) return;

  const nombre = document.querySelector('meta[name="apple-mobile-web-app-title"]')?.content || 'SM CACAO';
  const clave = 'sm_instalar_cerrado_' + nombre;
  const cerradoHace = () => { try { return Date.now() - Number(localStorage.getItem(clave) || 0); } catch (e) { return Infinity; } };
  if (cerradoHace() < 7 * 86400000) return;   // si lo cerró, no molestar por 7 días

  const ua = navigator.userAgent;
  const esIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const esSafari = esIOS && !/CriOS|FxiOS|EdgiOS/.test(ua);
  let aviso = null;

  function mostrar(html, conBoton) {
    if (document.getElementById('smInstalar')) return;
    const d = document.createElement('div');
    d.id = 'smInstalar';
    d.setAttribute('role', 'dialog');
    d.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:9999;max-width:460px;margin:0 auto;background:#2B1A12;color:#FFF8EC;border-radius:16px;padding:14px 16px;box-shadow:0 10px 30px rgba(0,0,0,.35);font:14px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;display:flex;gap:12px;align-items:center';
    d.innerHTML = `<img src="icon-192.png" alt="" style="width:44px;height:44px;border-radius:10px;flex:none">
      <div style="flex:1">${html}</div>
      ${conBoton ? '<button id="smInstalarSi" style="background:#E9B44C;color:#2B1A12;border:none;border-radius:10px;padding:9px 12px;font-weight:800;cursor:pointer">Instalar</button>' : ''}
      <button id="smInstalarNo" aria-label="Cerrar" style="background:none;border:none;color:#E9D9B8;font-size:22px;cursor:pointer;padding:0 4px">×</button>`;
    document.body.appendChild(d);
    document.getElementById('smInstalarNo').onclick = () => { try { localStorage.setItem(clave, String(Date.now())); } catch (e) {} d.remove(); };
    const si = document.getElementById('smInstalarSi');
    if (si) si.onclick = async () => { d.remove(); if (!aviso) return; aviso.prompt(); try { await aviso.userChoice; } catch (e) {} aviso = null; };
  }

  // Android / computadora
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); aviso = e;
    mostrar(`<b>Instala ${nombre}</b><br><span style="color:#E9D9B8">Ábrela como app, desde tu pantalla de inicio.</span>`, true);
  });
  window.addEventListener('appinstalled', () => document.getElementById('smInstalar')?.remove());

  // iPhone / iPad
  if (esIOS) setTimeout(() => mostrar(esSafari
    ? `<b>Instala ${nombre} en tu iPhone</b><br><span style="color:#E9D9B8">Toca <b>Compartir</b> <span style="font-size:16px">⬆️</span> abajo y luego <b>"Agregar a inicio"</b>.</span>`
    : `<b>Instala ${nombre} en tu iPhone</b><br><span style="color:#E9D9B8">Abre esta página en <b>Safari</b>, toca <b>Compartir</b> ⬆️ y <b>"Agregar a inicio"</b>.</span>`, false), 2500);
})();
