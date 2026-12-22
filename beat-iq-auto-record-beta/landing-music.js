(() => {
  const landing = document.getElementById('landingScreen');
  const audio = document.getElementById('landingMusic');
  const button = document.getElementById('landingMusicToggle');
  const promoButton = document.getElementById('watchBattle');
  const promoDialog = document.getElementById('watchBattleDialog');
  const promo = document.getElementById('watchBattleVideo');
  const preferenceKey = 'beat-iq-home-music';
  let wantsMusic = true;
  let suspended = false;
  let failed = false;
  try { wantsMusic = localStorage.getItem(preferenceKey) !== 'off'; } catch {}

  function updateLabel() {
    button.textContent = failed ? 'Music unavailable' : audio.paused ? 'Play music' : 'Pause music';
    button.disabled = failed;
  }

  function sync() {
    if (landing.hidden || promoDialog.open || document.hidden || suspended || !wantsMusic || failed) {
      audio.pause();
      return;
    }
    // A blocked first play leaves the visible Play music button available.
    audio.play().catch(updateLabel);
  }

  button.addEventListener('click', () => {
    wantsMusic = audio.paused;
    try { localStorage.setItem(preferenceKey, wantsMusic ? 'on' : 'off'); } catch {}
    sync();
  });
  promoButton.addEventListener('click', () => {
    if (promoDialog.open) return;
    promoDialog.showModal();
    sync();
    promo.play().catch(() => {});
  });
  promoDialog.addEventListener('close', () => {
    promo.pause();
    sync();
  });
  audio.addEventListener('play', updateLabel);
  audio.addEventListener('pause', updateLabel);
  audio.addEventListener('error', () => {
    failed = true;
    updateLabel();
  });
  new MutationObserver(sync).observe(landing, {attributes:true, attributeFilter:['hidden']});
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pagehide', () => { suspended = true; promo.pause(); sync(); });
  window.addEventListener('pageshow', () => { suspended = false; sync(); });
  sync();
})();
