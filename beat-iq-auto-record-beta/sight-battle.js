/* Local, two-player visual battle. Camera frames and clips stay in this tab. */
(() => {
  'use strict';
  const get = id => document.getElementById(id);
  const beatMs = 600;
  const phraseMs = beatMs * 8;
  const gridWidth = 12;
  const gridHeight = 16;
  const cells = gridWidth * gridHeight;
  const sampleMs = 75;
  const rounds = [4, 4, 4, 6, 6, 6, 8, 8, 8];
  const preview = get('sightCamera');
  const reference = get('sightReference');
  const sampler = document.createElement('canvas');
  sampler.width = gridWidth;
  sampler.height = gridHeight;
  const pixels = sampler.getContext('2d', {willReadFrequently: true});
  let game, stream, recorder, clipUrl, generation = 0, frameId;
  let stage = 'create', busy = false;

  function status(message) {
    get('sightStatus').textContent = message;
  }

  function moveCount(round) {
    return rounds[round - 1];
  }

  function refresh() {
    const {round, leader} = game;
    get('sightRound').textContent = 'Round '+round+' of 9 · '+moveCount(round)+' moves in one eight-count';
    get('sightCapture').hidden = stage !== 'create' && stage !== 'copy';
    get('sightWatch').hidden = stage !== 'watch';
    get('sightScore').hidden = stage !== 'score';
    get('sightResult').hidden = stage !== 'result';
    get('startSightTake').disabled = busy;
    get('startSightTake').textContent = stage === 'copy' ? 'Record your copy' : 'Record your sequence';
    get('nextSightTurn').textContent = leader === 1 ? 'Switch roles' : round === 9 ? 'Reveal winner' : 'Next round';
  }

  function closeCamera() {
    if (stream) stream.getTracks().forEach(track => track.stop());
    stream = null;
    preview.srcObject = null;
  }

  function clearReference() {
    reference.pause();
    reference.removeAttribute('src');
    reference.load();
    if (clipUrl) URL.revokeObjectURL(clipUrl);
    clipUrl = null;
  }

  function cancelCapture() {
    generation++;
    cancelAnimationFrame(frameId);
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    recorder = null;
    closeCamera();
    busy = false;
  }

  function startGame() {
    cancelCapture();
    clearReference();
    game = {round: 1, leader: 1, reference: null, scores: rounds.map(() => [null, null])};
    stage = 'create';
    refresh();
    status('Player 1, create your sequence. Keep your whole body in frame. Both players should use the same camera position.');
  }

  function enterSight() {
    showAppScreen('mode');
    get('modeScreen').hidden = true;
    get('sightScreen').hidden = false;
    startGame();
    get('sightTitle').focus();
  }

  function leaveSight() {
    if (game && stage !== 'result' && (busy || clipUrl || game.round > 1) &&
      !window.confirm('Leave this battle and clear its scores?')) return;
    cancelCapture();
    clearReference();
    game = null;
    get('sightScreen').hidden = true;
    showAppScreen('mode');
  }

  function readFrame() {
    const scale = Math.min(gridWidth / preview.videoWidth, gridHeight / preview.videoHeight);
    const width = preview.videoWidth * scale;
    const height = preview.videoHeight * scale;
    pixels.fillStyle = '#000';
    pixels.fillRect(0, 0, gridWidth, gridHeight);
    pixels.drawImage(preview, (gridWidth - width) / 2, (gridHeight - height) / 2, width, height);
    const rgba = pixels.getImageData(0, 0, gridWidth, gridHeight).data;
    return Float32Array.from({length: cells}, (_, index) => {
      const i = index * 4;
      return (rgba[i] * .21 + rgba[i + 1] * .72 + rgba[i + 2] * .07) / 255;
    });
  }

  function comparison(original, copy) {
    let similarity = 0;
    let active = 0;
    for (let index = 0; index < original.length; index++) {
      const a = original[index], b = copy[index];
      if (!a) continue;
      const energyA = a.reduce((sum, value) => sum + value, 0);
      if (energyA / cells < .009) continue;
      active++;
      if (!b) continue;
      const energyB = b.reduce((sum, value) => sum + value, 0);
      if (energyB / cells < .006) continue;
      let overlap = 0;
      for (let cell = 0; cell < cells; cell++) {
        overlap += Math.sqrt(a[cell] / energyA * b[cell] / energyB);
      }
      similarity += Math.min(1, overlap) * Math.sqrt(Math.min(energyA, energyB) / Math.max(energyA, energyB));
    }
    return active < 4 ? null : Math.round(100 * similarity / active);
  }

  function reviewTake(blob, motion) {
    if (stage === 'create') {
      if (!blob?.size || comparison(motion, motion) === null) {
        status('The camera needs more visible movement. Improve the lighting and record the sequence again.');
        return;
      }
      clearReference();
      clipUrl = URL.createObjectURL(blob);
      reference.src = clipUrl;
      game.reference = motion;
      stage = 'watch';
      get('copySightTake').disabled = true;
      status('Player '+(3 - game.leader)+', watch the full sequence. Then copy the moves in order.');
    } else {
      const score = comparison(game.reference, motion);
      if (score === null) {
        status('Timing could not be measured. Keep your whole body in frame and try again.');
        return;
      }
      game.scores[game.round - 1][2 - game.leader] = score;
      stage = 'score';
      get('sightScoreTitle').textContent = 'Player '+(3 - game.leader)+' · Round '+game.round;
      get('sightPoints').textContent = score+'%';
      status('Copy complete.');
    }
    refresh();
    if (stage === 'score') get('sightScoreTitle').focus();
    else reference.focus();
  }

  async function recordTake() {
    if (busy || (stage !== 'create' && stage !== 'copy')) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder !== 'function' || !pixels) {
      status('Camera recording is unavailable here. Open the game in Safari or Chrome over HTTPS.');
      return;
    }
    const run = ++generation;
    const creating = stage === 'create';
    busy = true;
    refresh();
    status('Allow camera access and get into position.');
    try {
      const camera = await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'},audio:false});
      if (generation !== run) {
        camera.getTracks().forEach(track => track.stop());
        return;
      }
      stream = camera;
      preview.srcObject = stream;
      await preview.play();
      if (generation !== run) return;
      const motion = Array(Math.ceil(phraseMs / sampleMs)).fill(null);
      let previous, lastSlot = -1;
      const chunks = [];
      let finished = false;
      let localRecorder = null;
      const finishTake = () => {
        if (generation !== run) return;
        localRecorder = null;
        recorder = null;
        closeCamera();
        busy = false;
        reviewTake(chunks.length ? new Blob(chunks, {type: chunks[0].type}) : null, motion);
        refresh();
      };
      if (creating) {
        localRecorder = new MediaRecorder(stream);
        recorder = localRecorder;
        localRecorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        localRecorder.onstop = () => {
          if (finished) finishTake();
          else if (run === generation) {
            cancelCapture();
            refresh();
            status('The camera stopped before the eight-count. Try again.');
          }
        };
      }
      const begins = performance.now() + 3 * beatMs;
      const ends = begins + phraseMs;
      const tick = now => {
        if (generation !== run) return;
        if (now < begins) {
          status('Ready in '+Math.ceil((begins - now) / beatMs)+'…');
        } else if (now < ends) {
          if (localRecorder?.state === 'inactive') localRecorder.start();
          const elapsed = now - begins;
          const slot = Math.floor(elapsed / sampleMs);
          get('sightProgress').value = Math.min(8, elapsed / beatMs + 1);
          status('Count '+(Math.floor(elapsed / beatMs) + 1)+' of 8');
          if (slot !== lastSlot && preview.readyState >= 2 && preview.videoWidth) {
            const current = readFrame();
            if (previous) motion[slot] = current.map((value, index) => Math.abs(value - previous[index]));
            previous = current;
            lastSlot = slot;
          }
        } else {
          finished = true;
          if (localRecorder && localRecorder.state !== 'inactive') localRecorder.stop();
          else finishTake();
          return;
        }
        frameId = requestAnimationFrame(tick);
      };
      frameId = requestAnimationFrame(tick);
    } catch {
      if (generation !== run) return;
      cancelCapture();
      refresh();
      status('Could not start the camera. Check permissions and try again.');
    }
  }

  function advance() {
    clearReference();
    game.reference = null;
    if (game.leader === 1) game.leader = 2;
    else if (game.round < rounds.length) {
      game.leader = 1;
      game.round++;
    } else {
      const totals = game.scores.reduce((sum, round) => [sum[0] + round[0], sum[1] + round[1]], [0, 0]);
      const result = totals[0] === totals[1] ? 'It’s a tie!' : 'Player '+(totals[0] > totals[1] ? 1 : 2)+' wins!';
      get('sightWinner').textContent = result;
      get('sightTotals').textContent = 'Player 1: '+totals[0]+' / 900 · Player 2: '+totals[1]+' / 900';
      get('sightScores').replaceChildren(...game.scores.map(round => {
        const item = document.createElement('li');
        item.textContent = 'Player 1: '+round[0]+'% · Player 2: '+round[1]+'%';
        return item;
      }));
      stage = 'result';
      status('All nine rounds complete.');
      refresh();
      get('sightWinner').focus();
      return;
    }
    stage = 'create';
    get('sightProgress').value = 0;
    refresh();
    status('Player '+game.leader+', create the next sequence.');
    get('startSightTake').focus();
  }

  get('chooseSight').onclick = enterSight;
  get('leaveSight').onclick = leaveSight;
  get('restartSight').onclick = startGame;
  get('startSightTake').onclick = () => {
    get('sightProgress').value = 0;
    recordTake();
  };
  get('nextSightTurn').onclick = advance;
  reference.onended = () => { if (stage === 'watch') get('copySightTake').disabled = false; };
  get('copySightTake').onclick = () => {
    if (stage !== 'watch') return;
    reference.pause();
    stage = 'copy';
    get('sightProgress').value = 0;
    refresh();
    status('Player '+(3 - game.leader)+', copy the sequence from memory.');
    get('startSightTake').focus();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game && busy) {
      cancelCapture();
      refresh();
      status('The camera paused when you left the page. Record this turn again.');
    }
  });
})();
