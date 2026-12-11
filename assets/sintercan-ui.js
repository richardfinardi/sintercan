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
      const back=document.querySelector('header.sc-header .sc-h-back');
      if(!back)return;
      back.title='Voltar ao Dashboard Gerencial';
      back.setAttribute('aria-label','Voltar ao Dashboard Gerencial');
      if(back.tagName==='A')back.href='../dashboard/';
      back.addEventListener('click',function(e){e.preventDefault();e.stopImmediatePropagation();location.assign('../dashboard/');},true);
    });
  }
  if (moduleName === 'acessos') {
    try { applyTheme(localStorage.getItem('theme')); } catch (_) {}
  }
})();
