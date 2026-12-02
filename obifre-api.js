'use strict';

window.Obifre = (() => {
  const script = document.currentScript;
  const native = window.Capacitor?.isNativePlatform?.() === true;
  const apiRoot = native && script.dataset.nativeApi
    ? new URL(script.dataset.nativeApi)
    : new URL(script.dataset.webApi || 'api/', script.src);
  let nativeToken;

  async function request(path, method = 'GET', body) {
    const options = {method, cache: 'no-store', redirect: 'error', credentials: native ? 'omit' : 'same-origin', headers: {}};
    if (method !== 'GET') {
      const current = await getSession();
      options.headers['X-CSRF-Token'] = current.csrf;
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    if (native) {
      options.headers['X-Obifre-Native'] = '1';
      if (nativeToken) options.headers['X-Obifre-Session'] = nativeToken;
    }
    const response = await fetch(new URL(path, apiRoot), options);
    const result = await response.json().catch(() => null);
    if (!response.ok || !result) {
      const error = new Error(result?.error || 'サーバーに接続できません');
      error.status = response.status;
      throw error;
    }
    if (native && result.sessionToken) nativeToken = result.sessionToken;
    return result;
  }

  async function getSession() {
    return request('auth.php');
  }

  async function login(role, code) {
    return request('auth.php', 'POST', {action: 'login', role, code});
  }

  async function logout() {
    return request('auth.php', 'POST', {action: 'logout'});
  }

  function boardGate(onReady, onLogout, canLogout = () => true) {
    const dialog = document.createElement('dialog');
    dialog.className = 'obifre-auth';
    dialog.innerHTML = '<form><h2>OBIFRE</h2><label>チームアクセスコード<input type="password" autocomplete="current-password" required></label><button>接続</button><p role="status"></p><a href="oral.html">ORAL TRAINER</a></form>';
    document.body.append(dialog);
    const form = dialog.querySelector('form');
    const input = form.querySelector('input');
    const button = form.querySelector('button');
    const status = form.querySelector('p');
    const logoutButton = document.createElement('button');
    logoutButton.className = 'obifre-logout';
    logoutButton.textContent = 'ログアウト';
    logoutButton.hidden = true;
    document.querySelector('header.obifre-common').append(logoutButton);
    const show = explicitLogout => {
      logoutButton.hidden = true;
      onLogout(explicitLogout);
      if (!dialog.open) dialog.showModal();
    };
    const unlock = () => {
      if (dialog.open) dialog.close();
      logoutButton.hidden = false;
      onReady();
    };
    dialog.addEventListener('cancel', event => event.preventDefault());
    form.addEventListener('submit', async event => {
      event.preventDefault();
      button.disabled = true;
      try {
        await login('board', input.value);
        input.value = '';
        status.textContent = '';
        unlock();
      } catch (error) {
        status.textContent = error.message;
      } finally {
        button.disabled = false;
      }
    });
    logoutButton.onclick = async () => {
      if (!canLogout()) return;
      try {
        await logout();
        show(true);
      } catch (error) {
        alert(error.message);
      }
    };
    show();
    getSession().then(current => { if (current.roles.board) unlock(); }).catch(error => {
      status.textContent = error.message;
    });
    return show;
  }

  return {request, getSession, login, logout, boardGate};
})();
