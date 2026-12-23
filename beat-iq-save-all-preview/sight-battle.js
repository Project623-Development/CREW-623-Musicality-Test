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
  const landscape = window.matchMedia('(orientation: landscape)');
  const reaction = get('sightReaction');
  const reactionContext = reaction.getContext('2d');
  const preview = get('sightCamera');
  const reference = get('sightReference');
  const attemptReplay = get('sightAttemptReplay');
  const attemptContext = attemptReplay.getContext('2d', {willReadFrequently: true});
  let afterComparison = null;
  const sampler = document.createElement('canvas');
  sampler.width = gridWidth;
  sampler.height = gridHeight;
  const pixels = sampler.getContext('2d', {willReadFrequently: true});
  let game, stream, recorder, canvasTrack, clipUrl, generation = 0, frameId;
  let batchUrl, downloadGeneration = 0, compiledUrl, compilation, winnerCapture;
  let stage = 'create', busy = false;
  const allVideoDownload=createAllVideoDownload(get('sightSaveAllVideos'),get('sightAllVideosStatus'),clip=>clip.filename,'BEAT-IQ-623-All-Sight-Battle-Videos.zip');

  function status(message) {
    get('sightStatus').textContent = message;
  }

  function moveCount(round) {
    return rounds[round - 1];
  }

  function refresh() {
    const {round, leader} = game;
    get('sightRound').textContent = 'Round '+round+' of 9 · '+moveCount(round)+' moves in one eight-count';
    const active = stage === 'create' || stage === 'replay' ? leader : (stage === 'result' || stage === 'level') ? 0 : 3 - leader;
    for (let player = 1; player <= 2; player++) {
      const panel = get('sightPlayer'+player);
      panel.classList.toggle('is-active', active === player);
      panel.classList.toggle('is-comparing', stage === 'compare');
      if (active === player && get('sightTurn').parentElement !== panel) panel.append(get('sightTurn'));
    }
    get('sightTurn').hidden = !active;
    get('sightPlayers').hidden = stage === 'result';
    get('sightRound').hidden = stage === 'result';
    get('sightRotate').hidden = landscape.matches || stage === 'result';
    get('sightOriginalCompare').hidden = stage !== 'compare';
    get('sightCopyCompare').hidden = stage !== 'compare';
    get('sightCapture').hidden = stage !== 'create' && stage !== 'copy';
    get('sightWatch').hidden = stage !== 'replay';
    get('sightScore').hidden = stage !== 'score';
    get('sightResult').hidden = stage !== 'result';
    get('sightScreen').classList.toggle('arcade-results', stage === 'result');
    get('restartSight').textContent = stage === 'result' ? 'Rematch' : 'Start over';
    get('finishSight').hidden = stage === 'result';
    get('closeSight').hidden = stage !== 'result';
    get('finishSight').disabled = busy;
    get('restartSight').disabled = busy;
    get('sightLevelUp').hidden = stage !== 'level';
    get('startSightTake').disabled = busy || !landscape.matches;
    get('startSightTake').textContent = stage === 'copy' ? 'Record your copy' : 'Record your sequence';
    get('nextSightTurn').textContent = leader === 1 ? 'Switch roles' : round === 9 ? 'Reveal winner' : 'Next round';
  }

  function clearCopy() {
    const video = get('sightCopyPreview');
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.hidden = true;
    const save = get('sightSaveCopy');
    save.removeAttribute('href');
    save.hidden = true;

  }

  function resetBatchDownload() {
    downloadGeneration++;
    if (batchUrl) URL.revokeObjectURL(batchUrl);
    batchUrl = null;
    const link = get('sightDownloadBatch');
    link.removeAttribute('href');
    link.hidden = true;
    get('sightDownloadStatus').textContent = '';
  }

  function updateDownloadSelection() {
    resetBatchDownload();
    get('sightPrepareDownloads').disabled = !game.recordings.some(clip => clip.selected);
  }

  async function prepareSightDownloads() {
    const selected = game.recordings.filter(clip => clip.selected);
    if (!selected.length) return;
    resetBatchDownload();
    const run = downloadGeneration;
    const link = get('sightDownloadBatch');
    const button = get('sightPrepareDownloads');
    button.disabled = true;
    try {
      if (selected.length === 1) {
        link.href = selected[0].url;
        link.download = selected[0].filename;
      } else {
        get('sightDownloadStatus').textContent = 'Preparing the video ZIP…';
        const zip = await makeSelectedZip(selected, undefined, clip => clip.filename);
        if (run !== downloadGeneration) return;
        batchUrl = URL.createObjectURL(zip);
        link.href = batchUrl;
        link.download = 'BEAT-IQ-623-Sight-Battle-Videos.zip';
      }
      link.hidden = false;
      link.focus();
      get('sightDownloadStatus').textContent = 'Tap Download selected videos. On iPhone, look in Files → Downloads.';
    } catch {
      if (run === downloadGeneration) get('sightDownloadStatus').textContent = 'Could not prepare the ZIP. Use the individual Save links.';
    } finally {
      if (run === downloadGeneration) button.disabled = false;
    }
  }

  function releaseRecordings() {
    winnerCapture?.abort();
    winnerCapture = null;
    get('sightWinnerCamera').srcObject = null;
    get('sightWinnerCapture').hidden = true;
    get('closeSight').disabled = false;
    compilation?.abort();
    compilation = null;
    if (compiledUrl) URL.revokeObjectURL(compiledUrl);
    compiledUrl = null;
    get('saveSightCompilation').removeAttribute('href');
    get('saveSightCompilation').hidden = true;
    get('compileSightVideo').disabled = false;
    get('sightCompileStatus').textContent = '';
    resetBatchDownload();
    allVideoDownload.update([]);
    if (game) game.recordings.forEach(clip => URL.revokeObjectURL(clip.url));
    get('sightDownloads').replaceChildren();
    get('sightRecordings').hidden = true;
  }

  function closeCamera() {
    if (canvasTrack) canvasTrack.stop();
    canvasTrack = null;
    reaction.hidden = true;
    preview.hidden = false;
    get('sightLiveScore').hidden = true;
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

  function closeComparison() {
    afterComparison = null;
    if (reference.parentElement !== get('sightWatch')) {
      reference.pause();
      get('sightWatch').append(reference);
    }
    attemptContext?.clearRect(0, 0, attemptReplay.width, attemptReplay.height);
  }

  function cancelCapture() {
    generation++;
    if (stage === 'compare') stage = 'copy';
    closeComparison();
    cancelAnimationFrame(frameId);
    stop();
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    recorder = null;
    closeCamera();
    busy = false;
  }

  function startGame() {
    cancelCapture();
    clearReference();
    clearCopy();
    releaseRecordings();
    game = {round: 1, leader: 1, reference: null, scores: rounds.map(() => [null, null]), recordings: []};
    stage = 'create';
    refresh();
    status('Player 1, create your sequence. Keep your whole body in frame. Both players should use the same camera position.');
  }

  function enterSight(event) {
    if (betaPremiumModesLocked) {
      showPremiumModeNotice('Test Your Sight', event.currentTarget);
      return;
    }
    showAppScreen('mode');
    get('modeScreen').hidden = true;
    get('sightScreen').hidden = false;
    document.body.classList.add('sight-active');
    startGame();
    (landscape.matches ? get('sightTitle') : get('sightRotate')).focus();
  }

  function leaveSight() {
    if (game && (game.recordings.length || busy || clipUrl || game.round > 1) &&
      !window.confirm('Close this battle? Unsaved recordings and scores will be cleared.')) return;
    cancelCapture();
    clearReference();
    clearCopy();
    releaseRecordings();
    game = null;
    get('sightScreen').hidden = true;
    document.body.classList.remove('sight-active');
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

  function archiveSightClip(blob, player, kind, mirrored) {
    const extension = blob.type.includes('mp4') ? '.mp4' : '.webm';
    const filename = 'BEAT-IQ-623-Sight-Round-'+game.round+'-Player-'+player+'-'+kind+extension;
    const clip = {url:URL.createObjectURL(blob), blob, filename, mirrored,
      label:'Round '+game.round+' · Player '+player+' · '+(kind === 'original' ? 'Original moves' : 'Copy and reaction')};
    game.recordings.push(clip);
    return clip;
  }

  function reviewTake(blob, motion, mirrored) {
    if (stage === 'create') {
      if (!blob?.size || comparison(motion, motion) === null) {
        status('The camera needs more visible movement. Improve the lighting and record the sequence again.');
        return;
      }
      clearReference();
      clipUrl = URL.createObjectURL(blob);
      reference.classList.toggle('is-unmirrored', !mirrored);
      reference.src = clipUrl;
      archiveSightClip(blob, game.leader, 'original', mirrored);
      game.reference = motion;
      stage = 'replay';
      status('Watch Player '+game.leader+'’s replay. The game switches sides when the clip ends.');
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
      if (blob?.size) {
        clearCopy();
        const clip = archiveSightClip(blob, 3 - game.leader, 'copy', mirrored);
        const video = get('sightCopyPreview');
        video.classList.toggle('is-unmirrored', !mirrored);
        video.src = clip.url;
        video.hidden = false;
        const save = get('sightSaveCopy');
        save.href = clip.url;
        save.download = clip.filename;
        save.textContent = mirrored ? 'Save score and reaction video' : 'Save reaction video';
        save.hidden = false;
      }
      status(mirrored ? 'Copy complete. Your score and reaction are in the video.' : 'Copy complete. The score is shown here. This browser could not embed the score or mirror the saved video.');
    }
    refresh();
    if (stage === 'score') get('sightScoreTitle').focus();
    else {
      reference.focus();
      const replayUrl = clipUrl;
      reference.play().catch(() => {
        if (stage === 'replay' && clipUrl === replayUrl) {
          status('Tap Play to watch Player '+game.leader+'’s replay. The game switches sides when the clip ends.');
        }
      });
    }
  }

  function scheduleReady(player) {
    stop();
    initBeatOutput();
    const key = 'coach-player-'+player;
    const clip = loadVoiceClip(key, 12000, beatPlayerVoiceData[key]);
    const ready = ctx.currentTime + .12;
    speakVoiceClip(ready, clip);
    const claps = ready + clip.duration + .18;
    const beat = beatMs / 1000;
    const begins = claps + 4 * beat;
    if (!noise) {
      noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * .2), ctx.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    }
    for (let index = 0; index < 4; index++) sound(claps + index * beat, 'clap');
    for (let index = 0; index < 8; index++) sound(begins + index * beat, 'click');
    return {claps, begins};
  }

  function drawSightVideoLabels(context, width, count) {
    const logo = get('videoBrandLogo');
    const size = Math.round(width * .12);
    const margin = Math.round(width * .025);
    context.save();
    context.globalAlpha = .85;
    if (logo.complete && logo.naturalWidth) {
      context.drawImage(logo, width - size - margin, margin, size, size);
    } else {
      context.font = 'bold '+Math.round(width * .025)+'px system-ui';
      context.textAlign = 'right';
      context.fillStyle = '#f6d570';
      context.fillText('BEAT IQ 623', width - margin, margin + Math.round(size / 3));
    }
    if (count) {
      context.globalAlpha = 1;
      context.fillStyle = '#100b20e6';
      context.fillRect(margin, margin, size, Math.round(size * .55));
      context.fillStyle = '#ffe17a';
      context.font = '900 '+Math.round(size * .3)+'px system-ui';
      context.textAlign = 'center';
      context.fillText(count+' / 8', margin + size / 2, margin + size * .38);
    }
    context.restore();
  }

  function drawReaction(value, elapsed, count = 0) {
    const w = reaction.width, h = reaction.height;
    reactionContext.fillStyle = '#090910';
    reactionContext.fillRect(0, 0, w, h);
    const scale = Math.min(w / preview.videoWidth, h / preview.videoHeight);
    const width = preview.videoWidth * scale, height = preview.videoHeight * scale;
    drawCameraImage(reactionContext, preview, {x:(w-width)/2, y:(h-height)/2, w:width, h:height}, true);
    drawSightVideoLabels(reactionContext, w, count);
    if (value === null) return;
    reactionContext.save();
    reactionContext.translate(w / 2, h * .76);
    const pop = Math.min(1, .65 + elapsed / .7);
    reactionContext.scale(pop, pop);
    reactionContext.fillStyle = '#100b20e6';
    reactionContext.fillRect(-135, -42, 270, 116);
    reactionContext.textAlign = 'center';
    reactionContext.fillStyle = '#fff4d0';
    reactionContext.font = 'bold 19px system-ui';
    reactionContext.fillText('PLAYER '+(3 - game.leader)+' · ROUND '+game.round, 0, -13);
    reactionContext.font = 'italic 900 64px system-ui';
    reactionContext.lineWidth = 5;
    reactionContext.strokeStyle = '#492107';
    reactionContext.strokeText(value+'%', 0, 53);
    reactionContext.shadowColor = '#ffaf38';
    reactionContext.shadowBlur = 19;
    reactionContext.fillStyle = '#ffe17a';
    reactionContext.fillText(value+'%', 0, 53);
    reactionContext.restore();
  }

  function captureAttemptFrame(time, frames) {
    if (!attemptContext || !preview.videoWidth) return;
    const w = attemptReplay.width, h = attemptReplay.height;
    const scale = Math.min(w / preview.videoWidth, h / preview.videoHeight);
    const width = preview.videoWidth * scale, height = preview.videoHeight * scale;
    attemptContext.fillStyle = '#090910';
    attemptContext.fillRect(0, 0, w, h);
    drawCameraImage(attemptContext, preview, {x:(w-width)/2, y:(h-height)/2, w:width, h:height}, true);
    drawSightVideoLabels(attemptContext, w, Math.min(8, Math.floor(time * 1000 / beatMs) + 1));
    frames.push({time, image: attemptContext.getImageData(0, 0, w, h)});
  }

  function startComparison(onEnd) {
    stage = 'compare';
    afterComparison = onEnd;
    const original = get('sightOriginalCompare');
    get('sightPlayer'+game.leader).append(original);
    get('sightPlayer'+(3 - game.leader)).append(get('sightCopyCompare'));
    original.append(reference);
    reference.currentTime = 0;
    refresh();
    status('Watch the original and the copy side by side.');
    original.scrollIntoView({block:'nearest'});
    reference.play().catch(() => {
      if (stage === 'compare') status('Tap Play on the original to watch both clips together.');
    });
  }

  async function recordTake() {
    if (!landscape.matches || busy || (stage !== 'create' && stage !== 'copy')) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder !== 'function' || !pixels) {
      status('Camera recording is unavailable here. Open the game in Safari or Chrome over HTTPS.');
      return;
    }
    const run = ++generation;
    const creating = stage === 'create';
    const player = creating ? game.leader : 3 - game.leader;
    busy = true;
    refresh();
    status('Allow camera access and get into position.');
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      const audioReady = ctx.resume().then(() => true, () => false);
      const camera = await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'},audio:false});
      if (generation !== run) {
        camera.getTracks().forEach(track => track.stop());
        return;
      }
      stream = camera;
      preview.srcObject = stream;
      await preview.play();
      if (!await audioReady) throw Error('Audio unavailable');
      if (generation !== run) return;
      if (!landscape.matches) throw Error('Landscape required');
      const motion = Array(Math.ceil(phraseMs / sampleMs)).fill(null);
      let previous, lastSlot = -1, finished = false, measured = false, score = null;
      let revealStart = null, replayIndex = 0;
      const attemptFrames = [];
      const chunks = [];
      const {claps, begins} = scheduleReady(player);
      const ends = begins + phraseMs / 1000;

      if (reactionContext && typeof reaction.captureStream === 'function') {
        try {
          reaction.width = 640;
          reaction.height = 360;
          drawReaction(null, 0);
          canvasTrack = reaction.captureStream(30).getVideoTracks()[0];
        } catch {
          canvasTrack = null;
        }
      }
      const usingCanvas = Boolean(canvasTrack);
      reaction.hidden = !usingCanvas;
      preview.hidden = usingCanvas;
      const tracks = [canvasTrack || stream.getVideoTracks()[0], ...(musicCapture?.stream.getAudioTracks() ?? [])];
      const localRecorder = new MediaRecorder(new MediaStream(tracks));
      recorder = localRecorder;
      const finishTake = () => {
        recorder = null;
        closeCamera();
        busy = false;
        reviewTake(chunks.length ? new Blob(chunks, {type: localRecorder.mimeType || chunks[0].type}) : null, motion, usingCanvas);
        refresh();
      };
      const interrupt = () => {
        if (run !== generation) return;
        cancelCapture();
        refresh();
        status('The camera was interrupted. Check permissions and try again.');
      };
      localRecorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      localRecorder.onerror = interrupt;
      localRecorder.onstop = () => {
        if (run !== generation) return;
        if (finished) finishTake();
        else interrupt();
      };
      const revealScore = () => {
        if (generation !== run) return;
        if (stage === 'compare') {
          closeComparison();
          stage = 'copy';
          try {
            if (localRecorder.state === 'paused') localRecorder.resume();
          } catch {
            interrupt();
            return;
          }
          refresh();
        }
        revealStart = ctx.currentTime;
        if (score !== null) {
          status('Player '+player+' scored '+score+'%');
          if (!canvasTrack) {
            get('sightLiveScore').textContent = score+'%';
            get('sightLiveScore').hidden = false;
          }
        }
      };
      status('Player '+player+', are you ready?');
      const tick = () => {
        if (generation !== run) return;
        try {
          const now = ctx.currentTime;
          if (stage === 'compare') {
            while (replayIndex > 0 && attemptFrames[replayIndex].time > reference.currentTime) replayIndex--;
            while (replayIndex + 1 < attemptFrames.length &&
                   attemptFrames[replayIndex + 1].time <= reference.currentTime) replayIndex++;
            attemptContext.putImageData(attemptFrames[replayIndex].image, 0, 0);
            frameId = requestAnimationFrame(tick);
            return;
          }
          const count = now >= begins && now < ends ? Math.floor((now - begins) * 1000 / beatMs) + 1 : 0;
          if (canvasTrack) drawReaction(revealStart === null ? null : score, revealStart === null ? 0 : now - revealStart, count);
          if (now >= begins - .08 && now < ends && localRecorder.state === 'inactive') localRecorder.start();
          if (now < begins) {
            if (now >= claps) status('Get ready · Clap '+Math.min(4, Math.floor((now - claps) * 1000 / beatMs) + 1));
          } else if (now < ends) {
            const elapsed = (now - begins) * 1000;
            const slot = Math.floor(elapsed / sampleMs);
            get('sightProgress').value = Math.min(8, elapsed / beatMs + 1);
            status('Count '+(Math.floor(elapsed / beatMs) + 1)+' of 8');
            if (slot !== lastSlot && preview.readyState >= 2 && preview.videoWidth) {
              const current = readFrame();
              if (previous) motion[slot] = current.map((value, index) => Math.abs(value - previous[index]));
              previous = current;
              lastSlot = slot;
              if (!creating && slot % 2 === 0) captureAttemptFrame(elapsed / 1000, attemptFrames);
            }
          } else {
            if (!creating && !measured) {
              measured = true;
              score = comparison(game.reference, motion);
              if (attemptFrames.length && clipUrl) {
                if (localRecorder.state === 'recording' && typeof localRecorder.pause === 'function') localRecorder.pause();
                startComparison(revealScore);
              } else {
                revealScore();
              }
            }
            if (creating || (revealStart !== null && now >= revealStart + 3)) {
              finished = true;
              if (localRecorder.state !== 'inactive') localRecorder.stop();
              else finishTake();
              return;
            }
          }
          frameId = requestAnimationFrame(tick);
        } catch {
          interrupt();
        }
      };
      frameId = requestAnimationFrame(tick);
    } catch {
      if (generation !== run) return;
      cancelCapture();
      refresh();
      status('Could not start camera or audio. Hold the phone sideways, check permissions and try again.');
    }
  }

  function waitForSightMedia(video, event, signal, seconds) {
    return new Promise((resolve, reject) => {
      function cleanup() {
        clearTimeout(deadline);
        video.removeEventListener(event, success);
        video.removeEventListener('error', failure);
        signal.removeEventListener('abort', failure);
      }
      function success() { cleanup(); resolve(); }
      function failure() { cleanup(); reject(new Error('Video playback was interrupted.')); }
      const deadline = setTimeout(failure, seconds * 1000);
      video.addEventListener(event, success, {once:true});
      video.addEventListener('error', failure, {once:true});
      signal.addEventListener('abort', failure, {once:true});
      if (signal.aborted) failure();
    });
  }

  async function compileSightVideo() {
    if (stage !== 'result' || compilation || !game?.recordings.length) return;
    const result = game;
    const message = get('sightCompileStatus');
    const button = get('compileSightVideo');
    const link = get('saveSightCompilation');
    button.disabled = true;
    link.hidden = true;
    const controller = new AbortController();
    compilation = controller;
    const {signal} = controller;
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const context = canvas.getContext('2d');
    const video = document.createElement('video');
    video.playsInline = true;
    video.preload = 'auto';
    video.style.cssText = 'position:fixed;left:-10px;width:1px;height:1px;';
    video.setAttribute('aria-hidden','true');
    document.body.append(video);
    let animation, source, output, connected, mixed, capture, exportRecorder, exportDone;
    const clips = [...result.recordings];
    try {
      if (!context || typeof canvas.captureStream !== 'function' || !ctx) throw Error('Video compilation is unavailable in this browser.');
      await ctx.resume();
      signal.throwIfAborted();
      stop();
      output = ctx.createMediaStreamDestination();
      source = ctx.createMediaElementSource(video);
      source.connect(output);
      if (beatOutput) { beatOutput.connect(output); connected = true; }
      capture = canvas.captureStream(24);
      mixed = new MediaStream([...capture.getVideoTracks(), ...output.stream.getAudioTracks()]);
      const mimeType = selectMime();
      exportRecorder = new MediaRecorder(mixed, mimeType ? {mimeType} : {});
      exportDone = new Promise((resolve, reject) => {
        const parts = [];
        exportRecorder.ondataavailable = event => { if (event.data.size) parts.push(event.data); };
        exportRecorder.onerror = () => reject(Error('Video encoding was interrupted.'));
        exportRecorder.onstop = () => parts.length
          ? resolve(new Blob(parts, {type:exportRecorder.mimeType || parts[0].type}))
          : reject(Error('No video was recorded.'));
      });
      // Handle an encoder failure even while a source clip is still playing.
      exportDone.catch(() => controller.abort());
      const {width:w, height:h} = canvas;
      for (const [index, clip] of clips.entries()) {
        signal.throwIfAborted();
        message.textContent = 'Combining video '+(index+1)+' of '+clips.length+'… Keep this screen open.';
        const loaded = waitForSightMedia(video, 'loadeddata', signal, 12);
        video.src = clip.url;
        await loaded;
        const draw = () => {
          context.fillStyle = '#090910';
          context.fillRect(0,0,w,h);
          if (video.readyState >= 2 && video.videoWidth) {
            const scale = Math.min(w/video.videoWidth,h/video.videoHeight);
            const width = video.videoWidth*scale, height = video.videoHeight*scale;
            drawCameraImage(context,video,{x:(w-width)/2,y:(h-height)/2,w:width,h:height},!clip.mirrored);
            if (!clip.mirrored) drawSightVideoLabels(context,w,0);
          }
          animation = requestAnimationFrame(draw);
        };
        draw();
        if (exportRecorder.state === 'inactive') exportRecorder.start();
        else if (exportRecorder.state === 'paused') exportRecorder.resume();
        const ended = waitForSightMedia(video, 'ended', signal, Math.max(20, (Number.isFinite(video.duration) ? video.duration : 10)+12));
        await Promise.all([ended,video.play()]);
        cancelAnimationFrame(animation);
        exportRecorder.pause();
      }
      signal.throwIfAborted();
      if (!clips.some(clip => clip.winner)) {
        message.textContent = 'Adding the winner reveal…';
        const drawWinner = () => {
          const background = context.createRadialGradient(w/2,h/2,10,w/2,h/2,w/2);
          background.addColorStop(0,'#642d1e');
          background.addColorStop(1,'#090910');
          context.fillStyle = background;
          context.fillRect(0,0,w,h);
          context.textAlign = 'center';
          context.fillStyle = '#ffe17a';
          context.font = 'italic 900 58px system-ui';
          context.fillText(get('sightWinner').textContent,w/2,h*.47,w-44);
          context.fillStyle = '#fff4d0';
          context.font = 'bold 22px system-ui';
          context.fillText(get('sightTotals').textContent,w/2,h*.64,w-44);
          drawSightVideoLabels(context,w,0);
          animation = requestAnimationFrame(drawWinner);
        };
        drawWinner();
        exportRecorder.resume();
        if (result.winners.length) playWinnerCelebration({
          winners:result.winners, hasRecordings:false,
          isCurrent:()=>game===result && !signal.aborted, onError:()=>{}
        });
        await new Promise(resolve=>setTimeout(resolve, 4500));
      }
      signal.throwIfAborted();
      exportRecorder.stop();
      const blob = await exportDone;
      signal.throwIfAborted();
      if (compiledUrl) URL.revokeObjectURL(compiledUrl);
      compiledUrl = URL.createObjectURL(blob);
      link.href = compiledUrl;
      link.download = 'BEAT-IQ-623-Full-Sight-Battle'+(blob.type.includes('mp4') ? '.mp4' : '.webm');
      link.hidden = false;
      message.textContent = 'Your full battle video is ready to save.';
      link.focus();
    } catch (error) {
      if (game === result) message.textContent = signal.aborted
        ? 'Compilation ended early. You can try again or save the individual clips.'
        : 'Could not compile the video. You can still save the individual clips.';
    } finally {
      cancelAnimationFrame(animation);
      video.pause();
      video.removeAttribute('src');
      video.load();
      video.remove();
      source?.disconnect();
      if (connected) beatOutput.disconnect(output);
      if (exportRecorder && exportRecorder.state !== 'inactive') exportRecorder.stop();
      capture?.getTracks().forEach(track=>track.stop());
      output?.stream.getTracks().forEach(track=>track.stop());
      if (compilation === controller) {
        compilation = null;
        button.disabled = false;
      }
    }
  }

  function announceSightWinner() {
    const result = game;
    if (stage !== 'result' || compilation || !result?.winners?.length) return;
    playWinnerCelebration({
      winners: result.winners,
      hasRecordings: result.recordings.length > 0,
      isCurrent: () => game === result && stage === 'result',
      onError: () => status('Tap Replay winner announcement to hear the result.')
    });
  }

  function renderSightDownloads() {
    allVideoDownload.update(game.recordings);
    get('sightRecordings').hidden = !game.recordings.length;
    const highlightClip = game.recordings.find(clip => clip.winner) ??
      game.recordings.findLast(clip => clip.label.endsWith('Copy and reaction'));
    const highlight = get('sightHighlight');
    highlight.hidden = !highlightClip;
    if (highlightClip) {
      highlight.href = highlightClip.url;
      highlight.download = highlightClip.filename;
    }
    get('sightDownloads').replaceChildren(...game.recordings.map(clip => {
      const item = document.createElement('li');
      const label = document.createElement('label');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.onchange = () => {
        clip.selected = check.checked;
        updateDownloadSelection();
      };
      label.append(check, ' '+clip.label+' ');
      const link = document.createElement('a');
      link.href = clip.url;
      link.download = clip.filename;
      link.textContent = 'Save';
      link.setAttribute('aria-label', 'Save '+clip.label);
      item.append(label, link);
      return item;
    }));
    updateDownloadSelection();
  }

  async function captureWinnerReaction(title) {
    const result = game;
    const controller = new AbortController();
    winnerCapture = controller;
    const {signal} = controller;
    const video = get('sightWinnerCamera');
    const canvas = get('sightWinnerCapture');
    const context = canvas.getContext('2d');
    const winner = get('sightWinner');
    let camera, canvasStream, recording, drawFrame;
    let revealed = false;
    function showWinner() {
      if (game !== result || !winnerCapture || winnerCapture !== controller || revealed) return;
      revealed = true;
      winner.textContent = title;
      announceSightWinner();
    }
    busy = true;
    refresh();
    get('sightTotals').hidden = true;
    get('sightRecordings').hidden = true;
    get('closeSight').disabled = true;
    status('Both players, get in frame for the winner reveal.');
    try {
      if (!context || typeof canvas.captureStream !== 'function' || !navigator.mediaDevices?.getUserMedia) throw Error('Reaction capture unavailable');
      camera = await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'},audio:false});
      signal.throwIfAborted();
      video.srcObject = camera;
      await video.play();
      signal.throwIfAborted();
      canvas.hidden = false;
      const {width:w,height:h} = canvas;
      const draw = () => {
        if (signal.aborted) return;
        context.fillStyle = '#090910';
        context.fillRect(0,0,w,h);
        if (video.readyState >= 2 && video.videoWidth) {
          const scale = Math.min(w/video.videoWidth,h/video.videoHeight);
          const width = video.videoWidth*scale, height = video.videoHeight*scale;
          drawCameraImage(context,video,{x:(w-width)/2,y:(h-height)/2,w:width,h:height},true);
        }
        drawSightVideoLabels(context,w,0);
        if (revealed) {
          context.fillStyle = '#100b20e6';
          context.fillRect(0,h*.76,w,h*.24);
          context.textAlign = 'center';
          context.font = 'italic 900 42px system-ui';
          context.fillStyle = '#ffe17a';
          context.fillText(title,w/2,h*.91,w-32);
        }
        drawFrame = requestAnimationFrame(draw);
      };
      draw();
      canvasStream = canvas.captureStream(24);
      const tracks = [...canvasStream.getVideoTracks(), ...(musicCapture?.stream.getAudioTracks() ?? [])];
      const mimeType = selectMime();
      recording = new MediaRecorder(new MediaStream(tracks), mimeType ? {mimeType} : {});
      const finished = new Promise((resolve, reject) => {
        const parts = [];
        recording.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
        recording.onerror = () => reject(Error('Winner recording interrupted'));
        recording.onstop = () => resolve(parts.length ? new Blob(parts,{type:recording.mimeType || parts[0].type}) : null);
      });
      finished.catch(()=>controller.abort());
      recording.start();
      await new Promise(resolve=>setTimeout(resolve,1500));
      signal.throwIfAborted();
      showWinner();
      await new Promise(resolve=>setTimeout(resolve,4500));
      signal.throwIfAborted();
      recording.stop();
      const blob = await finished;
      signal.throwIfAborted();
      if (blob?.size) result.recordings.push({url:URL.createObjectURL(blob), blob, mirrored:true, winner:true,
        filename:'BEAT-IQ-623-Winner-Reaction'+(blob.type.includes('mp4') ? '.mp4' : '.webm'), label:'Winner reveal and reactions'});
    } catch {
      // A winner can still be shown if camera or canvas recording is unavailable.
      if (game === result && winnerCapture === controller && !signal.aborted) showWinner();
    } finally {
      cancelAnimationFrame(drawFrame);
      if (recording && recording.state !== 'inactive') recording.stop();
      canvasStream?.getTracks().forEach(track=>track.stop());
      camera?.getTracks().forEach(track=>track.stop());
      if (winnerCapture === controller) {
        if (!revealed) winner.textContent = title;
        winnerCapture = null;
        video.srcObject = null;
        canvas.hidden = true;
        busy = false;
        get('closeSight').disabled = false;
        get('sightTotals').hidden = false;
        get('replaySightWinner').hidden = false;
        status(result.recordings.some(clip=>clip.winner)
          ? 'Save the winner reaction, individual clips, or the full battle video.'
          : 'Winner reaction recording was unavailable. You can still save your battle clips.');
        refresh();
        renderSightDownloads();
      }
    }
  }

  function finishSight() {
    if (busy || stage === 'result') return;
    clearReference();
    clearCopy();
    const completed = game.scores.filter(round => round.every(Number.isFinite));
    const totals = completed.reduce((sum, round) => [sum[0] + round[0], sum[1] + round[1]], [0, 0]);
    game.winners = completed.length ? winnerIndices({totals}) : [];
    const result = !game.winners.length ? 'No completed rounds' : game.winners.length === 2
      ? 'It’s a tie!' : 'Player '+(game.winners[0] + 1)+' wins!';
    get('replaySightWinner').hidden = true;
    get('sightHighlight').hidden = true;
    get('sightWinner').textContent = game.winners.length ? 'Get ready for the winner reveal!' : result;
    get('sightTotals').textContent = 'Player 1: '+totals[0]+' / '+(completed.length * 100)+' · Player 2: '+totals[1]+' / '+(completed.length * 100);
    get('sightScores').replaceChildren(...completed.map(round => {
      const item = document.createElement('li');
      item.textContent = 'Player 1: '+round[0]+'% · Player 2: '+round[1]+'%';
      return item;
    }));
    stage = 'result';
    status(completed.length+' of 9 rounds counted. Save any clips before closing or starting over.');
    refresh();
    const winner = get('sightWinner');
    winner.focus({preventScroll:true});
    winner.closest('.sight-winner-card').scrollIntoView({block:'start', behavior:'instant'});
    if (game.winners.length) captureWinnerReaction(result);
    else { get('sightTotals').hidden = false; renderSightDownloads(); }
  }

  function advance() {
    clearReference();
    clearCopy();
    game.reference = null;
    if (game.leader === 1) game.leader = 2;
    else if (game.round < rounds.length) {
      game.leader = 1;
      const previousMoveCount = moveCount(game.round);
      game.round++;
      const moves = moveCount(game.round);
      if (moves !== previousMoveCount) {
        stage = 'level';
        get('sightLevelMessage').textContent = 'This time, you have to do '+(moves === 6 ? 'six' : 'eight')+' moves in one eight-count.';
        status('');
        refresh();
        get('sightLevelTitle').focus();
        return;
      }
    } else {
      finishSight();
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
  get('finishSight').onclick = finishSight;
  get('replaySightWinner').onclick = announceSightWinner;
  get('compileSightVideo').onclick = compileSightVideo;
  get('sightPrepareDownloads').onclick = prepareSightDownloads;
  get('closeSight').onclick = leaveSight;
  get('restartSight').onclick = () => {
    if (busy) return;
    if ((clipUrl || game.recordings.length || game.round > 1) &&
        !window.confirm('Start over? Unsaved recordings and scores will be cleared.')) return;
    startGame();
  };
  get('startSightTake').onclick = () => {
    get('sightProgress').value = 0;
    recordTake();
  };
  get('nextSightTurn').onclick = advance;
  get('continueSightLevel').onclick = () => {
    if (stage !== 'level') return;
    stage = 'create';
    get('sightProgress').value = 0;
    refresh();
    status('Player 1, create your '+moveCount(game.round)+'-move sequence.');
    get('startSightTake').focus();
  };
  reference.onerror = () => { if (stage === 'compare') afterComparison?.(); };
  reference.onended = () => {
    if (stage === 'compare') {
      afterComparison?.();
      return;
    }
    if (stage !== 'replay') return;
    stage = 'copy';
    get('sightProgress').value = 0;
    refresh();
    status('Player '+(3 - game.leader)+', copy the sequence from memory.');
    get('startSightTake').focus();
  };
  landscape.addEventListener('change', () => {
    if (!game) return;
    const promptFocused = document.activeElement === get('sightRotate');
    if (!landscape.matches && busy) {
      cancelCapture();
      status('Turn your phone sideways and record this turn again.');
    }
    refresh();
    if (landscape.matches && promptFocused) get('sightTitle').focus();
    if (!landscape.matches && stage !== 'result') get('sightRotate').focus();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && compilation) compilation.abort();
    if (document.hidden && winnerCapture) { winnerCapture.abort(); return; }
    if (document.hidden && game && busy) {
      cancelCapture();
      refresh();
      status('The camera paused when you left the page. Record this turn again.');
    }
  });
})();
