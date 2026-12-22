let membershipReturnScreen = 'welcome';
let membershipTrigger = null;

function showPremiumModeNotice(title, trigger) {
  membershipReturnScreen = appScreen;
  membershipTrigger = trigger;
  document.getElementById('membershipRequirement').textContent =
    title + ' requires a paid Beat IQ+ membership.';
  showAppScreen('membership');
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
  element('membershipBack').addEventListener('click', () => {
    showAppScreen(membershipReturnScreen);
    membershipTrigger?.focus();
    membershipTrigger = null;
  });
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
