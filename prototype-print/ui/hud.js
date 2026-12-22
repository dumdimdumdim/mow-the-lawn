export function createHUD({ motor, toggleEngine, sound }) {
  const engineEl = document.getElementById('engine');
  const engineLabel = engineEl.querySelector('.label');
  function updateEngineUI() {
    engineEl.classList.toggle('off', !motor.on);
    engineEl.setAttribute('aria-pressed', String(motor.on));
    engineLabel.textContent = motor.on ? (motor.crank > 0 ? 'Engine: starting…' : 'Engine: on') : 'Engine: off';
  }
  engineEl.addEventListener('click', () => { toggleEngine(); engineEl.blur(); });

  // звук: вкл/выкл рядом с двигателем
  const muteEl = document.getElementById('mute');
  function updateMuteUI() {
    const m = sound.isMuted();
    if (!muteEl) return;
    muteEl.classList.toggle('muted', m);
    muteEl.setAttribute('aria-pressed', String(m));
    muteEl.title = m ? 'Sound: off' : 'Sound: on';
  }
  if (muteEl) {
    muteEl.addEventListener('click', () => {
      sound.setMuted(!sound.isMuted());
      updateMuteUI();
      muteEl.blur();
    });
    updateMuteUI();
  }

  // ползунки громкости в меню: Motor (motorBus) и Nature (natureBus), значения в localStorage
  const volMotorEl = document.getElementById('volMotor');
  const volNatureEl = document.getElementById('volNature');
  function syncVolUI() {
    const v = sound.vols;
    if (volMotorEl) { volMotorEl.value = String(Math.round(v.motor * 100)); }
    if (volNatureEl) { volNatureEl.value = String(Math.round(v.nature * 100)); }
    const ml = document.getElementById('volMotorVal'), nl = document.getElementById('volNatureVal');
    if (ml) ml.textContent = String(Math.round(v.motor * 100));
    if (nl) nl.textContent = String(Math.round(v.nature * 100));
  }
  if (volMotorEl) {
    volMotorEl.addEventListener('input', () => { sound.setMotorVol(volMotorEl.value / 100); syncVolUI(); });
  }
  if (volNatureEl) {
    volNatureEl.addEventListener('input', () => { sound.setNatureVol(volNatureEl.value / 100); syncVolUI(); });
  }
  syncVolUI();
  return { updateEngineUI, updateMuteUI };
}
