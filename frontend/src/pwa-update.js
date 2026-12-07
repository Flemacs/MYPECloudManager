// Cuando se instala una versión nueva del sistema, recarga la página una sola vez
if ('serviceWorker' in navigator) {
  let recargado = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (recargado) return;
    recargado = true;
    window.location.reload();
  });
}
