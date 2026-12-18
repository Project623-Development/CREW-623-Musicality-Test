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
      player: 1, round: 1, attempt: 0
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

function nextFreestyleTurn() {
  if (!freestyle || busy || startingPlay || cameraPending || !takeBlob || !completedTake) return;
  const nextRound = freestyle.player === freestyle.players;
  if (nextRound) {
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
  focusPlay();
}

function playSongExcerpt(time) {
  const source = ctx.createBufferSource();
  source.buffer = freestyle.buffer;
  source.connect(beatOutput);
  source.start(time, freestyle.excerpt, freestyle.phraseBeats * freestyle.beat);
  nodes.push(source);
}
