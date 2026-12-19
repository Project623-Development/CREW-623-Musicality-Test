function showPremiumModeNotice(title, trigger) {
  const modal = document.getElementById('premiumModeNotice');
  document.getElementById('premiumModeTitle').textContent = title;
  if (modal.open) return;
  modal.addEventListener('close', () => trigger?.focus(), {once:true});
  modal.showModal();
}

(() => {
  const element = id => document.getElementById(id);
  for (const [shortcut, mode] of [['homeSolo', 'chooseSolo'], ['homeBeatBattle', 'chooseMulti']]) {
    element(shortcut).addEventListener('click', () => {
      element('enterGame').click();
      element(mode).click();
    });
  }
  for (const [id, title] of [['homeFreestyle', 'Freestyle to My Song'], ['homeSightLocked', 'Test Your Sight']]) {
    element(id).addEventListener('click', event => showPremiumModeNotice(title, event.currentTarget));
  }
  const settings = document.querySelector('.arcade-settings');
  document.addEventListener('click', event => {
    if (settings.open && !settings.contains(event.target)) settings.open = false;
  });
  settings.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !settings.open) return;
    settings.open = false;
    settings.querySelector('summary').focus();
  });
})();
