/* Tema compartilhado entre abas do portal. Os botoes locais continuam responsaveis pela escolha. */
(function () {
  'use strict';
  var root = document.documentElement;
  var moduleName = root.getAttribute('data-sc-ui');
  if (!moduleName || moduleName === 'clientes') return;
  function applyTheme(value) {
    var dark = value === 'dark' || (!value && window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (moduleName === 'acessos') root.dataset.theme = dark ? 'dark' : 'light';
    else root.classList.toggle('dark', dark);
  }
  window.addEventListener('storage', function (event) {
    if (event.key === 'theme' || event.key === null) {
      try { applyTheme(localStorage.getItem('theme')); } catch (_) {}
    }
  });
  if (new URLSearchParams(location.search).has('dg')) {
    document.addEventListener('DOMContentLoaded', function(){
      const h=document.querySelector('body > header, #app header, header');if(!h)return;
      const a=document.createElement('a');a.href='../dashboard/';a.textContent='← Dashboard';a.style.cssText='display:inline-flex;align-items:center;flex-shrink:0;white-space:nowrap;font-size:12px;font-weight:700;padding:7px 10px;border:1px solid var(--sc-line);border-radius:8px;color:var(--sc-accent-text);background:var(--sc-panel);';h.append(a);
    });
  }
  if (moduleName === 'acessos') {
    try { applyTheme(localStorage.getItem('theme')); } catch (_) {}
  }
})();
