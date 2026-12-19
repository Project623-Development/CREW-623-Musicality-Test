(() => {
  const element = id => document.getElementById(id);
  element('homeSight').addEventListener('click', () => element('chooseSight').click());
  for (const [shortcut, mode] of [['homeSolo', 'chooseSolo'], ['homeFreestyle', 'chooseFreestyle']]) {
    element(shortcut).addEventListener('click', () => {
      element('enterGame').click();
      element(mode).click();
    });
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
