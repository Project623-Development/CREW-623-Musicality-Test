(() => {
  const byId = id => document.getElementById(id);
  const account = byId('beatAccountDialog');
  const admin = byId('beatAdminDialog');
  const form = byId('beatAccountForm');
  const reset = byId('beatPasswordForm');
  const status = byId('beatAccountStatus');
  const signOut = byId('beatSignOut');
  const adminButton = byId('openBeatAdmin');
  const config = window.beatIqAccountsConfig;
  const redirectTo = new URL('./', location.href).href;
  let client;
  let member = null;
  let owner = false;
  let recovery = false;
  let sequence = 0;

  function applyUser(user) {
    member = user?.email_confirmed_at ? user : null;
    owner = false;
    adminButton.disabled = true;
    signOut.hidden = !member;
    if (!member) {
      if (admin.open) admin.close();
      byId('beatRecentSignups').replaceChildren();
      if (['welcome','mode','game'].includes(appScreen)) showAppScreen('landing');
    }
  }

  async function refreshUser() {
    const request = ++sequence;
    const { data } = await client.auth.getUser();
    if (request !== sequence) return;
    if (data.user?.id !== member?.id || !data.user?.email_confirmed_at) applyUser(data.user);
    if (!member) return;
    const response = await client.from('beat_iq_admins').select('user_id')
      .eq('user_id', member.id).maybeSingle();
    if (request !== sequence) return;
    owner = Boolean(response.data);
    adminButton.disabled = !owner;
    if (!owner && admin.open) admin.close();
  }

  const ready = (async () => {
    if (!config?.url || !config.publishableKey) return false;
    try {
      const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm');
      client = createClient(config.url, config.publishableKey);
      client.auth.onAuthStateChange((event) => {
        setTimeout(() => {
          if (event === 'SIGNED_OUT') {
            sequence++;
            recovery = false;
            applyUser(null);
          } else if (event === 'PASSWORD_RECOVERY') {
            recovery = true;
            showAccount();
          } else {
            refreshUser().catch(() => {});
          }
        }, 0);
      });
      await refreshUser();
      return true;
    } catch {
      return false;
    }
  })();

  function showAccount() {
    form.hidden = recovery;
    reset.hidden = !recovery;
    status.textContent = recovery ? 'Choose a new password.' : '';
    if (!account.open) account.showModal();
  }

  window.beatIqAccounts = {
    canPlay: () => Boolean(member && !recovery),
    async open() {
      if (member && !recovery) {
        showAppScreen('welcome');
        return;
      }
      showAccount();
      if (!await ready) status.textContent = 'Account signup is not available yet.';
      else if (member && !recovery && account.open) {
        account.close();
        showAppScreen('welcome');
      }
    }
  };

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const action = event.submitter?.value || 'signin';
    const emailField = form.elements.email;
    if (!emailField.reportValidity()) return;
    const fields = new FormData(form);
    const email = String(fields.get('email')).trim();
    const password = String(fields.get('password'));
    if (action === 'signup' && password.length < 8) {
      status.textContent = 'Use a password with at least 8 characters.';
      return;
    }
    const buttons = Array.from(form.querySelectorAll('button'));
    buttons.forEach(button => { button.disabled = true; });
    status.textContent = 'One moment…';
    try {
      if (!await ready) {
        status.textContent = 'Account signup is not available yet.';
        return;
      }
      if (action === 'reset') {
        const result = await client.auth.resetPasswordForEmail(email, { redirectTo });
        status.textContent = result.error ? 'Could not request a reset. Try again.' : 'Check your email for a reset link.';
        return;
      }
      if (action === 'signup') {
        const result = await client.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo } });
        status.textContent = result.error ? 'Could not create your account. Check your details and try again.' : 'Check your email to confirm your account before playing.';
        form.elements.password.value = '';
        return;
      }
      const result = await client.auth.signInWithPassword({ email, password });
      if (result.error || !result.data.user?.email_confirmed_at) {
        status.textContent = 'Sign-in failed. Check your email, password, and confirmation link.';
        return;
      }
      applyUser(result.data.user);
      form.reset();
      account.close();
      showAppScreen('welcome');
      refreshUser().catch(() => {});
    } catch {
      status.textContent = 'Unable to reach account services. Try again.';
    } finally {
      buttons.forEach(button => { button.disabled = false; });
    }
  });

  reset.addEventListener('submit', async event => {
    event.preventDefault();
    const button = reset.querySelector('button');
    button.disabled = true;
    try {
      const { error } = await client.auth.updateUser({ password: reset.elements.password.value });
      if (error) {
        status.textContent = 'Could not save the password. Request a new reset link if this one expired.';
        return;
      }
      reset.reset();
      recovery = false;
      await refreshUser();
      showAccount();
      status.textContent = 'Password updated. Return to Members to play.';
    } catch {
      status.textContent = 'Unable to update the password. Try again.';
    } finally {
      button.disabled = false;
    }
  });

  signOut.addEventListener('click', async () => {
    if (!client) return;
    const { error } = await client.auth.signOut({scope:'local'});
    if (error) {
      showAccount();
      status.textContent = 'Unable to sign out. Try again.';
    }
  });

  adminButton.addEventListener('click', async () => {
    if (!owner || admin.open) return;
    const countLabel = byId('beatSignupCount');
    const list = byId('beatRecentSignups');
    list.replaceChildren();
    countLabel.textContent = 'Loading confirmed signups…';
    admin.showModal();
    try {
      const result = await client.from('beat_iq_signups')
        .select('email,signed_up_at', {count:'exact'})
        .order('signed_up_at', {ascending:false}).limit(50);
      if (!owner || !admin.open) return;
      if (result.error) throw result.error;
      countLabel.textContent = result.count + ' confirmed signups';
      const dates = new Intl.DateTimeFormat(undefined, {dateStyle:'medium'});
      for (const signup of result.data) {
        const row = document.createElement('li');
        row.textContent = signup.email + ' · ' + dates.format(new Date(signup.signed_up_at));
        list.append(row);
      }
    } catch {
      if (admin.open) countLabel.textContent = 'Unable to load signups. Close and reopen to try again.';
    }
  });
})();
