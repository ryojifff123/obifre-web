
'use strict';

window.Obifre = (() => {
  const script = document.currentScript;
  const base = new URL('.', script.src);
  const native = window.Capacitor?.isNativePlatform?.() === true;

  const apiRoot = native && script.dataset.nativeApi
    ? new URL(script.dataset.nativeApi)
    : new URL(script.dataset.webApi || 'api/', script.src);

  let nativeToken;
  const tokenKey = 'obifre.native.session:' + apiRoot.href;
  if (native) {
    try {
      const saved = sessionStorage.getItem(tokenKey);
      if (/^[a-zA-Z0-9,-]{22,128}$/.test(saved || '')) nativeToken = saved;
    } catch {}
  }

  async function request(path, method = 'GET', body, binary = false) {
    const options = {
      method,
      cache: 'no-store',
      redirect: 'error',
      credentials: native ? 'omit' : 'same-origin',
      headers: {}
    };

    if (method !== 'GET') {
      const current = await getSession();
      options.headers['X-CSRF-Token'] = current.csrf;
      if (body instanceof FormData) {
        options.body = body;
      } else {
        options.headers['Content-Type'] = 'application/json';
        options.body = JSON.stringify(body);
      }
    }

    if (native) {
      options.headers['X-Obifre-Native'] = '1';

      if (nativeToken) {
        options.headers['X-Obifre-Session'] = nativeToken;
      }
    }

    let response;
    try {
      response = await fetch(new URL(path, apiRoot), options);
    } catch {
      throw new Error('サーバーとの通信を確認できません。通信環境を確認してください');
    }
    if (response.ok && binary) return response.blob();
    const result = await response.json().catch(() => null);

    if (!response.ok || !result) {
      const error = new Error(
        result?.error || 'サーバーに接続できません'
      );

      error.status = response.status;
      throw error;
    }

    if (native && result.sessionToken) {
      nativeToken = result.sessionToken;
      try { sessionStorage.setItem(tokenKey, nativeToken); } catch {}
    }

    return result;
  }

  async function getSession() {
    try {
      return await request('auth.php');
    } catch (error) {
      if (!nativeToken || error.status !== 401) throw error;
      nativeToken = undefined;
      try { sessionStorage.removeItem(tokenKey); } catch {}
      return request('auth.php');
    }
  }

  async function login(role, code) {
    const result = await request('auth.php', 'POST', {
      action: 'login',
      role,
      code
    });

    if (!result.roles?.[role]) {
      throw new Error('ログイン認証に失敗しました');
    }

    const current = await getSession();

    if (!current.roles?.[role]) {
      throw new Error(
        'ログイン情報を保持できません。セッション設定を確認してください。'
      );
    }

    return current;
  }

  async function logout() {
    return request('auth.php', 'POST', {
      action: 'logout'
    });
  }

  function boardGate(
    onReady,
    onLogout,
    canLogout = () => true
  ) {
    const dialog = document.createElement('dialog');

    dialog.className = 'obifre-auth';

    dialog.innerHTML = `
      <form>
        <h2>OBIFRE</h2>
        <label>
          チームアクセスコード
          <input
            type="password"
            autocomplete="current-password"
            required
          >
        </label>
        <button>接続</button>
        <p role="status"></p>
        <a href="${new URL('oral.html', base)}">ORAL TRAINER</a>
      </form>
    `;

    document.body.append(dialog);

    const form = dialog.querySelector('form');
    const input = form.querySelector('input');
    const button = form.querySelector('button');
    const status = form.querySelector('p');

    const logoutButton = document.createElement('button');

    logoutButton.className = 'obifre-logout';
    logoutButton.textContent = 'ログアウト';
    logoutButton.hidden = true;

    document.querySelector('header.obifre-common')
      .append(logoutButton);

    const show = explicitLogout => {
      logoutButton.hidden = true;
      onLogout(explicitLogout);

      if (!dialog.open) {
        dialog.showModal();
      }
    };

    const unlock = () => {
      if (dialog.open) {
        dialog.close();
      }

      logoutButton.hidden = false;
      onReady();
    };

    dialog.addEventListener('cancel', event => {
      event.preventDefault();
    });

    form.addEventListener('submit', async event => {
      event.preventDefault();

      button.disabled = true;
      status.textContent = '接続中...';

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
      if (!(await canLogout())) return;

      try {
        await logout();
        show(true);

      } catch (error) {
        alert(error.message);
      }
    };

    show();

    getSession()
      .then(current => {
        if (current.roles?.board) {
          unlock();
        }
      })
      .catch(error => {
        status.textContent = error.message;
      });

    return show;
  }

  return {
    request,
    getSession,
    login,
    logout,
    boardGate
  };
})();