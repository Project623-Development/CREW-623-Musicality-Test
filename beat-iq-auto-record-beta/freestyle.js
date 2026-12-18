// The audio file is decoded in this browser and stays on this device.
let freestyle = null;

function estimateSongBeatOrigin(buffer, beat) {
  const samples = buffer.getChannelData(0);
  const frames = Math.min(samples.length, Math.floor(buffer.sampleRate * 45));
  const hop = Math.max(1, Math.round(buffer.sampleRate / 100));
  const bins = new Float64Array(32);
  let previous = 0;
  for (let index = 0; index + hop <= frames; index += hop) {
    let energy = 0;
    for (let sample = index; sample < index + hop; sample += 4) {
      energy += samples[sample] ** 2;
    }
    energy = Math.sqrt(energy / Math.ceil(hop / 4));
    const onset = Math.max(0, energy - previous);
    const bin = Math.round(index / buffer.sampleRate / beat * bins.length) % bins.length;
    bins[bin] += onset * onset;
    previous = energy;
  }
  let strongest = 0;
  for (let index = 1; index < bins.length; index++) {
    if (bins[index] > bins[strongest]) strongest = index;
  }
  return strongest * beat / bins.length;
}

function pickSongExcerpt(buffer, beat, phraseBeats, origin, previous, random = Math.random) {
  const duration = phraseBeats * beat;
  const last = Math.floor((buffer.duration - origin - duration + 1e-9) / (4 * beat));
  if (last < 0) throw new Error('This song is too short for '+phraseBeats / 8+' eight-counts at that BPM.');
  const prior = previous === null ? -1 : Math.round((previous - origin) / (4 * beat));
  const skipPrior = last > 0 && prior >= 0 && prior <= last;
  const pick = Math.floor(random() * (last + 1 - Number(skipPrior)));
  return origin + (pick + Number(skipPrior && pick >= prior)) * 4 * beat;
}

function freestylePlayer() {
  return freestyle.players === 1 ? 'Solo' : 'Player ' + freestyle.player;
}

function freestyleTurnLabel() {
  return freestylePlayer() + ' · Round ' + freestyle.round;
}

async function startFreestyle(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = $('startFreestyle');
  const status = $('freestyleSetupStatus');
  const file = $('freestyleFile').files[0];
  const bpm = $('freestyleBpm').valueAsNumber;
  if (!file || !form.reportValidity() || button.disabled) return;
  if (file.size > 40 * 1024 * 1024) {
    status.textContent = 'Choose a song file under 40 MB.';
    return;
  }
  button.disabled = true;
  status.textContent = 'Loading the song…';
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
    if (form.hidden || appScreen !== 'mode') return;
    const beat = 60 / bpm;
    const phraseBeats = Number($('freestyleLength').value);
    const origin = estimateSongBeatOrigin(buffer, beat);
    const alignedOrigin = origin + phraseBeats * beat <= buffer.duration ? origin : 0;
    const excerpt = pickSongExcerpt(buffer, beat, phraseBeats, alignedOrigin, null);
    clearGallery();
    clearTake();
    freestyle = {
      buffer, beat, phraseBeats, origin: alignedOrigin, excerpt, name: file.name,
      players: Number($('freestylePlayers').value),
      perRound: $('freestyleSelection').value === 'round',
      player: 1, round: 1, attempt: 0,
      plannedRounds: $('freestyleRounds').valueAsNumber,
      turnScores: [], rounds: [], done: false
    };
    showAppScreen('game');
    syncUI();
    say('Listen to the random excerpt first. Freestyle when the same section repeats.');
    status.textContent = '';
  } catch (error) {
    status.textContent = error?.message?.startsWith('This song is too short')
      ? error.message
      : 'Could not open this song. Choose a playable MP3, M4A, or WAV file from Files.';
  } finally {
    button.disabled = false;
    if (status.textContent === 'Loading the song…') status.textContent = '';
  }
}

function freestyleScoreSummary(rounds, players) {
  const totals = Array(players).fill(0);
  for (const round of rounds) round.forEach((score, index) => { totals[index] += score; });
  const best = Math.max(...totals);
  const winners = rounds.length ? totals.flatMap((score, index) => score === best ? [index + 1] : []) : [];
  return {totals, winners};
}

function currentFreestyleScore() {
  return takeBlob && completedTake && Number.isFinite(timingResult?.percent) ? timingResult.percent : null;
}

function drawFreestyleTakeScore() {
  const reveal = $('freestyleTakeReveal');
  const showScore = freestyle?.players > 1 && !freestyle.done && !busy && !!takeBlob && completedTake;
  reveal.hidden = !showScore;
  if (!showScore) return;
  const score = currentFreestyleScore();
  const label = freestylePlayer()+' · Round '+freestyle.round;
  const points = score === null ? '' : score+'%';
  if ($('freestyleTakeLabel').textContent !== label) $('freestyleTakeLabel').textContent = label;
  if ($('freestyleTakePoints').textContent !== points) $('freestyleTakePoints').textContent = points;
  $('freestyleTakeUnavailable').hidden = score !== null;
}

function drawFreestyleScores() {
  const panel = $('freestyleResults');
  const multiplayer = freestyle?.players > 1;
  panel.hidden = !multiplayer;
  if (!multiplayer) {
    $('freestyleLatestScores').dataset.roundScores = '';
    $('freestyleLatestScores').replaceChildren();
    return;
  }

  const {rounds, players, plannedRounds, done, round} = freestyle;
  const {totals, winners} = freestyleScoreSummary(rounds, players);
  const current = currentFreestyleScore();
  const standings = totals.map((score, index) => 'Player '+(index + 1)+': '+score).join(' · ');
  const result = winners.length ? (winners.length > 1 ? 'Tie: ' : 'Winner: ') +
    winners.map(player => 'Player '+player).join(' & ') : 'No completed rounds to score';
  $('freestyleStanding').textContent = done
    ? result+' · '+rounds.length+' of '+plannedRounds+' rounds counted. '+standings
    : 'Round '+round+' of '+plannedRounds+' · '+freestylePlayer()+
      (current !== null ? ' scored '+current+'%' : completedTake && takeBlob ? ' · Timing unavailable. Try again.' : '')+
      (rounds.length ? ' · Totals: '+standings : '');

  const scoredCurrentRound = !done && current !== null && freestyle.turnScores.length === players - 1;
  const latestScores = scoredCurrentRound ? [...freestyle.turnScores, current] : rounds.at(-1);
  const earlierRounds = scoredCurrentRound ? rounds : rounds.slice(0, -1);
  const latestRoundNumber = scoredCurrentRound ? round : rounds.length;
  $('freestyleLatestRound').hidden = !latestScores;
  $('freestyleLatestRoundTitle').textContent = latestScores ? 'Round '+latestRoundNumber+' scores' : '';
  const grid = $('freestyleLatestScores');
  const signature = latestScores ? latestRoundNumber+':'+latestScores.join(',') : '';
  if (grid.dataset.roundScores !== signature) {
    grid.dataset.roundScores = signature;
    grid.replaceChildren(...(latestScores ?? []).map((score, index) => {
      const row = document.createElement('li');
      const player = document.createElement('span');
      const points = document.createElement('strong');
      player.className = 'freestyle-score-player';
      player.textContent = 'Player '+(index + 1);
      points.className = 'score-number';
      points.textContent = score+'%';
      row.append(player, points);
      return row;
    }));
  }
  $('freestyleRoundScores').hidden = !earlierRounds.length;
  $('freestyleScoreRows').replaceChildren(...earlierRounds.map(scores => {
    const row = document.createElement('li');
    row.textContent = scores.map((score, index) => 'Player '+(index + 1)+': '+score+'%').join(' · ');
    return row;
  }));
  $('replayFreestyleWinner').hidden = !done || !winners.length;
  $('finishFreestyleEarly').hidden = done;
  $('finishFreestyleEarly').disabled = busy || startingPlay || cameraPending;
}

function revealFreestyleResult() {
  freestyle.done = true;
  stop();
  releaseCamera();
  clearTake();
  syncUI();
  renderGallery();
  $('freestyleResultsTitle').focus({preventScroll: true});
  $('freestyleResults').scrollIntoView({block: 'start'});
  playChampion();
}

function finishFreestyleEarly() {
  if (!freestyle || freestyle.players < 2 || freestyle.done || busy || startingPlay || cameraPending) return;
  const score = currentFreestyleScore();
  if (freestyle.turnScores.length === freestyle.players - 1 && score !== null) {
    freestyle.rounds.push([...freestyle.turnScores, score]);
  } else if ((freestyle.turnScores.length || takeBlob) &&
    !window.confirm('Reveal the result now? Only completed rounds count. Your recordings will still be available to save.')) {
    return;
  }
  revealFreestyleResult();
}

function nextFreestyleTurn() {
  if (!freestyle || freestyle.done || busy || startingPlay || cameraPending || !takeBlob || !completedTake) return;
  const multiplayer = freestyle.players > 1;
  if (multiplayer) {
    const score = currentFreestyleScore();
    if (score === null) return;
    freestyle.turnScores.push(score);
  }
  const nextRound = freestyle.player === freestyle.players;
  if (nextRound) {
    if (multiplayer) {
      freestyle.rounds.push(freestyle.turnScores);
      freestyle.turnScores = [];
      if (freestyle.rounds.length === freestyle.plannedRounds) {
        revealFreestyleResult();
        return;
      }
    }
    freestyle.round++;
    freestyle.player = 1;
  } else {
    freestyle.player++;
  }
  if (!freestyle.perRound || nextRound) {
    const {buffer, beat, phraseBeats, origin, excerpt} = freestyle;
    freestyle.excerpt = pickSongExcerpt(buffer, beat, phraseBeats, origin, excerpt);
  }
  freestyle.attempt = 0;
  clearTake();
  syncUI();
  say('Listen first, then freestyle to the repeat.');
  if (multiplayer && nextRound) {
    $('freestyleLatestRoundTitle').focus({preventScroll: true});
    $('freestyleResults').scrollIntoView({block: 'start'});
  } else {
    focusPlay();
  }
}

function updateFreestyleRoundsInput() {
  const multiplayer = Number($('freestylePlayers').value) > 1;
  $('freestyleRoundsLabel').hidden = !multiplayer;
  $('freestyleRounds').disabled = !multiplayer;
}

function playSongExcerpt(time) {
  const source = ctx.createBufferSource();
  source.buffer = freestyle.buffer;
  source.connect(beatOutput);
  source.start(time, freestyle.excerpt, freestyle.phraseBeats * freestyle.beat);
  nodes.push(source);
}
