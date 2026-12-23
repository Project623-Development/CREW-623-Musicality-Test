/* BEAT IQ 623 — local-only Record Me challenge. */
'use strict';
let musicCapture, beatBoost, cameraStream, mediaRecorder, capturedStream, takeBlob, takeUrl, brandedTrack, brandFrame=0;
let brandCanvas=null,brandDraw=null,brandOutro=null,outroTimer=0,takeScoreEmbedded=false,takeLogoEmbedded=false;
const SCORE_REVEAL_MS=2200,RECORD_FPS=30,FRAME_INTERVAL=1000/RECORD_FPS;
const challengeCaption='Hear it. Feel it. Move it. And excel in your musicality. #BeatIQ623 #BeatIQChallenge';
let battle=null,soloStartedAt=1,soloCompleted=0,soloAttempted=0,soloFinished=false;
const SOLO_MAX=50,SOLO_PASS=85;
function battleLevelForRound(start,round){return Math.min(SOLO_MAX,chosenSoloStart(start)+Math.max(0,round-1));}
function chosenSoloStart(value){const n=Number(value);return Number.isInteger(n)&&n>=1&&n<=SOLO_MAX?n:1;}
function soloClearedCount(){return soloCompleted>=soloStartedAt?soloCompleted-soloStartedAt+1:0;}
function soloHighestReached(){return Math.max(soloStartedAt,soloAttempted,Number($('level').value));}
function soloPassed(){return completedTake&&Number.isFinite(timingResult?.percent)&&timingResult.percent>=SOLO_PASS;}
let cameraLandscape=false;
function landscapeMode(){return window.matchMedia?window.matchMedia('(orientation: landscape)').matches:window.innerWidth>window.innerHeight;}
function cameraConstraints(wide,exact=false){return {facingMode:{[exact?'exact':'ideal']:$('cameraFacing').value},width:{ideal:wide?960:540},height:{ideal:wide?540:960},aspectRatio:{ideal:wide?16/9:9/16},resizeMode:{ideal:'none'},frameRate:{ideal:30,max:30}};}
let recordSequence=0, playSequence=0, startingPlay=false, busy=false, cameraPending=false, hiddenPage=false, completedTake=false, timingSession=null, timingResult=null, timingFrame=0;
const controls=['play','next','level','palette','tempo','beatVolume','lead','redoTake','discardTake','saveTake','shareEligibility','shareTake','copyCaption','motionOpt','advanceLevel','nextRound','cameraFacing','mirrorCamera'];
function applyBeatVolume(){
  const percent = Number($('beatVolume').value);
  $('beatVolValue').textContent = percent+'%';
  if (!beatOutput || !beatBoost) return;
  beatOutput.gain.setTargetAtTime(1.35 * Math.min(percent, 100) / 100, ctx.currentTime, .02);
  beatBoost.gain.setTargetAtTime(Math.max(100, percent) / 100, ctx.currentTime, .02);
}
function initBeatOutput(){
  if(beatOutput)return;
  beatOutput=ctx.createGain();beatBoost=ctx.createGain();applyBeatVolume();
  // A little midrange presence helps rhythm accents translate on phone speakers.
  const presence=ctx.createBiquadFilter();presence.type='peaking';presence.frequency.value=1450;presence.Q.value=.8;presence.gain.value=2.4;
  const compressor=ctx.createDynamicsCompressor();compressor.threshold.value=-12;compressor.knee.value=16;compressor.ratio.value=5;compressor.attack.value=.006;compressor.release.value=.16;
  const limiter=ctx.createDynamicsCompressor();limiter.threshold.value=-2;limiter.knee.value=0;limiter.ratio.value=20;limiter.attack.value=.003;limiter.release.value=.08;
  beatOutput.connect(presence);presence.connect(compressor);compressor.connect(beatBoost);beatBoost.connect(limiter);limiter.connect(ctx.destination);
  if(typeof ctx.createMediaStreamDestination==='function'){
    musicCapture=ctx.createMediaStreamDestination();limiter.connect(musicCapture);
  }
}
function stage(id){
  for(const name of ['stepReady','stepListen','stepMove']) $(name).classList.toggle('active',id===name);
}
function say(message){$('challengeStatus').textContent=message;}
function readyCamera(){return !!cameraStream&&cameraStream.getVideoTracks().some(t=>t.readyState==='live');}
function syncUI(){
  for(const id of controls) $(id).disabled=busy||startingPlay;
  for(const id of ['play','next','level','palette','tempo','beatVolume','beatDelay','lead','motionOpt','cameraFacing','mirrorCamera']) $(id).disabled=busy||startingPlay||cameraPending||!!takeBlob;
  const cameraLocked=busy||startingPlay||cameraPending||!!takeBlob||!!battle?.done||(!battle&&soloFinished);
  $('cameraSelf').disabled=cameraLocked;$('cameraOther').disabled=cameraLocked;$('cameraPreviewToggle').disabled=cameraLocked;
  $('cameraSelf').setAttribute('aria-pressed',String($('cameraFacing').value==='user'));$('cameraOther').setAttribute('aria-pressed',String($('cameraFacing').value==='environment'));
  $('cameraPreviewToggle').textContent=readyCamera()?'Close preview':'Preview camera';$('cameraPreview').classList.toggle('mirror-camera',$('mirrorCamera').checked);
  $('play').textContent=brandOutro?'Adding score to video…':busy?'● Recording both eight-counts…':startingPlay||cameraPending?'Starting camera…':takeBlob?'Recording complete':'▶ Play & Record';
  $('finishTake').hidden=!busy||!!brandOutro;
  $('recBadge').hidden=!!brandOutro||!mediaRecorder||mediaRecorder.state!=='recording';
  $('takeActions').hidden=!takeBlob||busy;$('takePrivacy').textContent='Completed recordings stay in your temporary game gallery. After the game ends, scroll down to select and save your favorites.';$('saveTake').hidden=true;$('shareTake').hidden=true;$('shareEligibility').closest('label').hidden=true;$('copyCaption').hidden=true;
  $('shareTake').disabled=busy||!takeBlob||!$('shareEligibility').value;$('videoGallery').inert=busy||startingPlay||cameraPending;if(busy||startingPlay||cameraPending)$('galleryPreview').pause();
  const level=Number($('level').value);
  $('soloLevel').hidden=!!battle;$('soloPassHint').hidden=!!battle;$('soloPassHint').textContent='Started at Level '+soloStartedAt+'. Score 85% to unlock the next level.';$('soloLevel').textContent='Level '+level+' / '+SOLO_MAX+' · '+soloTier(level);
  $('advanceLevel').disabled=busy||startingPlay||!takeBlob||!completedTake||soloFinished;
  $('advanceLevel').textContent=soloPassed()?(level>=SOLO_MAX?'See achievement':'Next challenge →'):'Try this level again';
  $('nextRound').hidden=true;$('nextRound').disabled=true;
  $('finishSolo').hidden=!!battle||soloFinished||!soloAttempted;$('finishSolo').disabled=busy||startingPlay||cameraPending;
  $('soloResult').hidden=!!battle||!soloFinished;$('recordChallenge').hidden=!!battle?.done||(!battle&&soloFinished);$('videoGallery').hidden=!galleryReady();
  $('redoTake').hidden=!battle&&completedTake;$('discardTake').hidden=!battle&&completedTake;
  if(!battle){$('level').disabled=true;$('next').disabled=true;$('tempo').disabled=true;$('motionOpt').disabled=true;if(soloFinished){$('play').disabled=true;$('play').textContent='Solo complete';$('redoTake').disabled=true;$('discardTake').disabled=true;}}
  updateBattleControls();
  $('gamePanel').hidden=!battle;
  $('changeMode').disabled=busy||cameraPending||startingPlay;
  $('countdownMode').disabled=$('changeMode').disabled;
  for(const button of document.querySelectorAll('.guide-open'))button.disabled=busy||cameraPending||startingPlay;
  $('freestyleTrack').hidden = !freestyle;
  $('nextFreestyleTurn').hidden = !freestyle || freestyle.done || !takeBlob || !completedTake || busy;
  drawFreestyleScores();
  if (freestyle) {
    $('challengeTitle').textContent = 'Freestyle to My Song';
    const scored = freestyle.players > 1;
    const lastPlayer = freestyle.player === freestyle.players;
    $('nextFreestyleTurn').disabled = scored && currentFreestyleScore() === null;
    $('nextFreestyleTurn').textContent = !lastPlayer ? 'Next player' :
      scored && freestyle.round === freestyle.plannedRounds ? 'Reveal winner' : 'Next round';
    $('recordChallenge').hidden = freestyle.done;
    $('freestyleTrack').textContent = freestyleTurnLabel() + ' · ' + freestyle.phraseBeats / 8 + ' eight-counts · ' + freestyle.name;
    $('soloLevel').hidden = true;
    $('soloPassHint').hidden = true;
    $('advanceLevel').hidden = true;
    $('finishSolo').hidden = true;
    $('redoTake').hidden = false;
    $('discardTake').hidden = false;
    $('takePrivacy').textContent = 'Open My Videos below to save your freestyle recordings.';
    if (busy && !brandOutro) $('play').textContent = '● Recording freestyle…';
  }
  const compositing=!!brandCanvas&&!!brandedTrack&&busy; $('outroPreview').closest('.camera-frame').classList.toggle('compositing',compositing);
  $('cameraPreview').hidden=!readyCamera()||!!takeBlob;
  $('takePreview').hidden=!takeBlob;$('liveBrandOverlay').hidden=!!takeBlob||compositing;
  $('camPlaceholder').hidden=readyCamera()||!!takeBlob||!!brandOutro;
  $('outroPreview').hidden=!compositing;
}
function clearTake(){
  $('takePreview').pause();$('takePreview').removeAttribute('src');$('takePreview').load();
  if(takeUrl)URL.revokeObjectURL(takeUrl);
  takeUrl=null;takeBlob=null;completedTake=false;timingResult=null;takeScoreEmbedded=false;takeLogoEmbedded=false;$('timingResults').hidden=true;$('timingAdvice').hidden=true;$('shareEligibility').value='';
}
function releaseCamera(){
  const stream=cameraStream;cameraStream=null;
  if(stream)stream.getTracks().forEach(t=>t.stop());
  $('cameraPreview').srcObject=null;
}
async function openCamera(){
  if(cameraPending||busy||takeBlob)return false;
  if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){
    say('Camera recording needs a supported browser over HTTPS. Try Safari or Chrome.');return false;
  }
  cameraPending=true;syncUI();say('Allow camera access when asked.');
  try{
    cameraLandscape=landscapeMode();
    const requestedFacing=$('cameraFacing').value;let stream;
    try{stream=await navigator.mediaDevices.getUserMedia({video:cameraConstraints(cameraLandscape,true),audio:false});}catch(e){if(!['OverconstrainedError','NotFoundError','ConstraintNotSatisfiedError','TypeError'].includes(e.name))throw e;stream=await navigator.mediaDevices.getUserMedia({video:cameraConstraints(cameraLandscape),audio:false});}
    const track=stream.getVideoTracks()[0];
    const actual=track?.getSettings?.().facingMode;
    if(actual&&actual!==requestedFacing){stream.getTracks().forEach(t=>t.stop());say((requestedFacing==='environment'?'Rear':'Front')+' camera is not available. Select the other camera to play.');return false;}
    if(cameraLandscape&&track?.getCapabilities&&track?.applyConstraints){try{const z=track.getCapabilities().zoom;if(Number.isFinite(z?.min)&&track.getSettings().zoom>z.min)await track.applyConstraints({advanced:[{zoom:z.min}]});}catch{}}
    $('cameraPreview').classList.toggle('rear-camera',$('cameraFacing').value==='environment');
    if(hiddenPage||document.hidden){stream.getTracks().forEach(t=>t.stop());return false;}
    cameraStream=stream;
    for(const track of stream.getVideoTracks()) track.addEventListener('ended',()=>{
      if(cameraStream!==stream)return;
      if(busy&&!brandOutro){completedTake=false;finishRecording('Camera disconnected.');}
      releaseCamera();syncUI();
      if(!takeBlob)say('Camera disconnected. Press Play & Record to try again.');
    });
    $('cameraPreview').srcObject=stream;$('cameraPreview').hidden=false;
    await $('cameraPreview').play().catch(()=>{});
    if(!$('cameraPreview').videoWidth)await new Promise(resolve=>{const v=$('cameraPreview');let t;const done=()=>{clearTimeout(t);v.removeEventListener('loadedmetadata',done);resolve();};v.addEventListener('loadedmetadata',done,{once:true});t=setTimeout(done,900);});
    if(hiddenPage||document.hidden){releaseCamera();return false;}
    return readyCamera();
  }catch(e){releaseCamera();say('Camera unavailable. Check permissions and press Play & Record to try again.');return false;}
  finally{cameraPending=false;syncUI();}
}
async function chooseCamera(facing){
  if(busy||startingPlay||cameraPending||takeBlob||battle?.done||(!battle&&soloFinished))return;
  if($('cameraFacing').value===facing)return;
  const wasPreviewing=readyCamera();releaseCamera();$('cameraFacing').value=facing;syncUI();
  if(wasPreviewing){if(await openCamera())say('Camera preview ready. Frame the dancers, then press Play & Record.');}
  else say((facing==='environment'?'Rear camera':'Selfie camera')+' selected. Preview to frame the dancers, or press Play & Record.');
}
async function toggleCameraPreview(){
  if(busy||startingPlay||cameraPending||takeBlob||battle?.done||(!battle&&soloFinished))return;
  if(readyCamera()){releaseCamera();syncUI();say('Camera preview closed. Press Play & Record when ready.');return;}
  if(await openCamera())say('Camera preview only — not recording. Frame the dancers, then press Play & Record.');
}
$('cameraSelf').onclick=()=>chooseCamera('user');$('cameraOther').onclick=()=>chooseCamera('environment');$('cameraPreviewToggle').onclick=toggleCameraPreview;$('mirrorCamera').onchange=syncUI;
function stopBranding(){
  if(outroTimer)clearTimeout(outroTimer);outroTimer=0;
  if(brandFrame)clearTimeout(brandFrame);brandFrame=0;
  if(brandedTrack)brandedTrack.stop();brandedTrack=null;
  brandCanvas=null;brandDraw=null;brandOutro=null;const preview=$('outroPreview');preview.hidden=true;preview.closest('.camera-frame').classList.remove('compositing');delete preview.dataset.previewFit;for(const prop of ['width','height','left','top','clipPath'])preview.style[prop]='';
}
function expressiveCheer(p){
  const names={'YOU SMASHED IT!':'You smashed it!','GREAT JOB!':'Great job!','GREAT EFFORT!':'Great effort!','NICE EFFORT!':'Nice effort!'};
  return names[p.cheer]||p.cheer;
}
function drawScoreReveal(c,p,elapsed){
  const high=p.level==='high',practice=p.level==='practice';
  const color=high?'#ffdc6a':practice?'#a8e9ff':'#ffe5a0',shade=practice?'#224e78':'#8a4a13';
  c.save();
  // A feathered scrim keeps the expressive lettering legible while the dancer stays visible.
  const scrim=c.createLinearGradient(0,0,0,570);scrim.addColorStop(0,'rgba(8,8,14,.90)');scrim.addColorStop(.65,'rgba(8,8,14,.83)');scrim.addColorStop(1,'rgba(8,8,14,0)');
  c.fillStyle=scrim;c.fillRect(0,0,720,570);
  if(high){
    c.save();c.beginPath();c.rect(0,0,720,465);c.clip();
    const phase=Math.min(1,elapsed/500);
    for(let n=0;n<20;n++){
      const a=n*Math.PI/10+phase*.12,cx=360,cy=241,inner=96,outer=480;
      c.beginPath();c.moveTo(cx+Math.cos(a-.035)*inner,cy+Math.sin(a-.035)*inner);
      c.lineTo(cx+Math.cos(a)*outer,cy+Math.sin(a)*outer);
      c.lineTo(cx+Math.cos(a+.035)*inner,cy+Math.sin(a+.035)*inner);c.closePath();
      c.fillStyle=n%3===0?'rgba(255,217,91,.35)':'rgba(255,160,35,.16)';c.fill();
    }
    c.restore();
  }
  // Slanted paint strokes, not a square results card.
  c.save();c.translate(360,135);c.rotate(-.065);
  c.beginPath();c.moveTo(-303,-48);c.lineTo(300,-40);c.lineTo(283,45);c.lineTo(-315,40);c.closePath();
  const ribbon=c.createLinearGradient(-300,0,300,0);ribbon.addColorStop(0,practice?'#23537e':'#a35b13');ribbon.addColorStop(.5,practice?'#0f263f':'#4c260f');ribbon.addColorStop(1,'rgba(14,16,25,.2)');c.fillStyle=ribbon;c.fill();
  c.textAlign='center';c.textBaseline='middle';c.lineJoin='round';
  c.font=practice?'italic 700 60px Georgia, serif':'italic 900 64px "Avenir Next Condensed", "Arial Narrow", "Trebuchet MS", sans-serif';
  c.strokeStyle='#101018';c.lineWidth=9;c.strokeText(expressiveCheer(p),0,0,615);c.fillStyle='#fff8e7';c.fillText(expressiveCheer(p),0,0,615);c.restore();
  c.save();c.translate(360,260);c.rotate(-.085);c.textAlign='center';c.textBaseline='middle';c.lineJoin='round';
  c.font='italic 900 155px "Avenir Next Condensed", "Arial Narrow", "Trebuchet MS", sans-serif';
  const value=p.number||'—';
  c.strokeStyle='#0b0b14';c.lineWidth=24;c.strokeText(value,4,12,615);
  c.strokeStyle=shade;c.lineWidth=13;c.strokeText(value,1,7,615);
  c.fillStyle=shade;c.fillText(value,1,7,615);
  c.strokeStyle='#101019';c.lineWidth=8;c.strokeText(value,0,0,615);
  const lettering=c.createLinearGradient(0,-95,0,85);lettering.addColorStop(0,'#fffdf2');lettering.addColorStop(.45,color);lettering.addColorStop(1,practice?'#53a8f6':'#e89b32');
  c.fillStyle=lettering;c.shadowColor=practice?'#5db8ff66':'#ffc74d88';c.shadowBlur=22;c.fillText(value,0,0,615);c.restore();
  c.textAlign='center';c.fillStyle='#fff';c.font='600 26px "Avenir Next", system-ui, sans-serif';c.fillText(p.number?'Estimated timing':'Timing feedback',360,359,610);
  c.fillStyle='#ececec';c.font='500 24px "Avenir Next", system-ui, sans-serif';c.fillText(p.detail,360,394,615);
  if(p.challengeLabel){c.textAlign='center';c.fillStyle='#fff';c.font='bold 25px system-ui';c.fillText(p.challengeLabel,360,48,615);}
  const closing=p.shortTip==='SUPER AWESOME!'?'Super Awesome!':p.shortTip;
  c.save();c.translate(360,445);c.rotate(-.025);c.textAlign='center';c.lineJoin='round';c.font='italic 700 35px Georgia, serif';c.strokeStyle='#121319';c.lineWidth=6;c.strokeText(closing,0,0,615);c.fillStyle=color;c.fillText(closing,0,0,615);c.restore();
  // Sparkle accents for the top performance band.
  if(high){
    c.strokeStyle=color;c.lineWidth=5;c.lineCap='round';for(const [x,y,size] of [[85,198,13],[632,206,20],[590,329,11],[126,329,9]]){c.beginPath();c.moveTo(x-size,y);c.lineTo(x+size,y);c.moveTo(x,y-size);c.lineTo(x,y+size);c.stroke();}
  }
  c.restore();
}
function drawScoreForFrame(c,p,elapsed,w,h){c.save();const s=w>h?.68*h/720:w/720;c.translate((w-720*s)/2,0);c.scale(s,s);drawScoreReveal(c,p,elapsed);c.restore();}
function drawVideoBrand(c,logo,w=720,h=1280,footer=140){
  // A reserved footer leaves the complete dance frame visible above it.
  const y=h-footer,q=footer/140;c.save();
  const bg=c.createLinearGradient(0,y,w,h);bg.addColorStop(0,'#0b0b0e');bg.addColorStop(1,'#19130a');c.fillStyle=bg;c.fillRect(0,y,w,footer);
  c.fillStyle='#d8a841';c.fillRect(0,y,w,3);
  const hasLogo=!!(logo?.complete&&logo.naturalWidth>0&&logo.naturalHeight>0);
  let x=32*q;
  if(hasLogo){c.drawImage(logo,22*q,y+17*q,106*q,106*q);x=148*q;takeLogoEmbedded=true;}
  c.textAlign='left';c.textBaseline='alphabetic';c.lineJoin='round';
  c.fillStyle='#f6d570';c.font='italic 900 '+44*q+'px "Avenir Next", system-ui, sans-serif';c.fillText('BEAT IQ 623',x,y+61*q,w-x-24);
  c.fillStyle='#fff';c.font='bold '+26*q+'px system-ui, sans-serif';c.fillText('#BeatIQChallenge',x,y+101*q,w-x-24);
  c.restore();
}
// Keep the official mark inside the actual camera pixels, not only the portrait letterbox/footer.
function drawFootageWatermark(c,logo,frame){
  if(!frame||frame.w<=0||frame.h<=0)return;
  const size=Math.min(126,Math.min(frame.w,frame.h)*.25);
  const margin=Math.min(Math.min(frame.w,frame.h)*.055,24);
  // Fixed lower-right placement inside the actual camera image, not the surrounding letterbox.
  const x=frame.x+frame.w-size-margin;
  const y=frame.y+frame.h-size-margin;
  c.save();c.globalAlpha=.52;
  if(logo?.complete&&logo.naturalWidth>0&&logo.naturalHeight>0){
    c.drawImage(logo,x,y,size,size);takeLogoEmbedded=true;
  }else{
    c.textAlign='center';c.textBaseline='middle';c.font='bold '+Math.max(12,size*.19)+'px system-ui,sans-serif';c.lineWidth=3;c.strokeStyle='#101010';c.fillStyle='#f6d570';c.strokeText('BEAT IQ 623',x+size/2,y+size/2,size);c.fillText('BEAT IQ 623',x+size/2,y+size/2,size);
  }
  c.restore();
}
// Fit the actual camera pixels in the live preview, without changing the exported canvas.
function previewPlacement(cw,ch,frame,vw,vh){
  if(!frame||!frame.w||!frame.h||!vw||!vh)return null;
  const scale=Math.min(vw/frame.w,vh/frame.h);
  return {width:cw*scale,height:ch*scale,left:(vw-frame.w*scale)/2-frame.x*scale,top:(vh-frame.h*scale)/2-frame.y*scale,clip:[frame.y/ch*100,(cw-frame.x-frame.w)/cw*100,(ch-frame.y-frame.h)/ch*100,frame.x/cw*100].map(n=>Math.max(0,n))};
}
function fitCompositedPreview(canvas,cw,ch,frame){
  const parent=canvas.closest('.camera-frame');
  const placement=previewPlacement(cw,ch,frame,parent.clientWidth,parent.clientHeight);
  if(!placement)return;
  const key=JSON.stringify(placement);if(canvas.dataset.previewFit===key)return;canvas.dataset.previewFit=key;
  for(const prop of ['width','height','left','top'])canvas.style[prop]=placement[prop]+'px';
  canvas.style.clipPath='inset('+placement.clip.map(n=>n.toFixed(5)+'%').join(' ')+')';
}
function drawCameraImage(c,video,frame,mirror){
  const {x,y,w,h}=frame;
  if(!mirror){c.drawImage(video,x,y,w,h);return;}
  c.save();c.translate(x+w,y);c.scale(-1,1);c.drawImage(video,0,0,w,h);c.restore();
}
function makeBrandedVideoTrack(){
  const video=$('cameraPreview'),logo=$('videoBrandLogo'),raw=cameraStream.getVideoTracks()[0];
  try{
    const mirror=$('mirrorCamera').checked,canvas=$('outroPreview'),cw=cameraLandscape?960:540,ch=cameraLandscape?540:960,footer=cameraLandscape?66:105,frameH=ch-footer;canvas.width=cw;canvas.height=ch;
    if(typeof canvas.captureStream!=='function'||!video.videoWidth)return raw;
    const c=canvas.getContext('2d');if(!c)return raw;
    const draw=()=>{
      if (brandOutro?.frozen) {
        c.drawImage(brandOutro.frozen,0,0,cw,ch);
      } else {
        c.fillStyle='#101010';c.fillRect(0,0,cw,ch);
        if(video.readyState>=2&&video.videoWidth){
          const scale=Math.min(cw/video.videoWidth,frameH/video.videoHeight),w=video.videoWidth*scale,h=video.videoHeight*scale,x=(cw-w)/2,y=(frameH-h)/2;
          drawCameraImage(c,video,{x,y,w,h},mirror);
          drawFootageWatermark(c,logo,{x,y,w,h});
          if (!brandOutro) fitCompositedPreview(canvas,cw,ch,{x,y,w,h});
        }
        drawVideoBrand(c,logo,cw,ch,footer);
      }
      if (brandOutro) {
        drawScoreForFrame(c,brandOutro.presentation,performance.now()-brandOutro.started,cw,ch);
        fitCompositedPreview(canvas,cw,ch,{x:0,y:0,w:cw,h:ch});
        brandOutro.frames++;
      }
    };
    canvas.hidden=false;canvas.closest('.camera-frame').classList.add('compositing');
    draw();const stream=canvas.captureStream(RECORD_FPS);brandedTrack=stream.getVideoTracks()[0];
    if(!brandedTrack){stopBranding();takeLogoEmbedded=false;return raw;}
    brandCanvas=canvas;brandDraw=draw;
    let due=performance.now()+FRAME_INTERVAL;
    const loop=()=>{if(!brandedTrack)return;try{draw();if(typeof brandedTrack.requestFrame==='function')brandedTrack.requestFrame();}catch(e){finishRecording('Video rendering was interrupted. Please try again.');return;}
      const now=performance.now();due=Math.max(due+FRAME_INTERVAL,now+2);brandFrame=setTimeout(loop,Math.max(2,due-now));};brandFrame=setTimeout(loop,FRAME_INTERVAL);
    return brandedTrack;
  }catch(e){stopBranding();takeLogoEmbedded=false;return raw;}
}
function selectMime(){
  if(typeof MediaRecorder.isTypeSupported!=='function')return '';
  return ['video/mp4','video/webm;codecs=vp8,opus','video/webm'].find(t=>MediaRecorder.isTypeSupported(t))||'';
}
function stopGeneratedAudio(){stop();}

// Camera-only motion change estimate. No face recognition, identity, upload or pose grade.
function stopTiming(){if(timingFrame)cancelAnimationFrame(timingFrame);timingFrame=0;}
function startTiming(start,end,targets,beat,flowWindows=[]){
  timingResult=null;stopTiming();
  if (!(freestyle?.players > 1) && !$('motionOpt').checked) return;
  const canvas=document.createElement('canvas');canvas.width=64;canvas.height=48;
  const c=canvas.getContext('2d',{willReadFrequently:true});
  if(!c)return;
  timingSession={samples:[],targets,beat,start,end,flowWindows};
  let previous=null,last=-Infinity;
  function sample(){
    if(!timingSession||!busy)return;
    const now=ctx.currentTime;
    if(now>end+.15)return;
    const v=$('cameraPreview');
    if(now>=start-.25&&now-last>=.040&&v.readyState>=2){
      last=now;
      try{
        c.drawImage(v,0,0,64,48);
        const data=c.getImageData(0,0,64,48).data;
        const gray=new Float32Array(data.length/4);
        for(let i=0;i<gray.length;i++)gray[i]=(data[i*4]+data[i*4+1]+data[i*4+2])/3;
        if(previous){let sum=0;for(let i=0;i<gray.length;i++)sum+=Math.abs(gray[i]-previous[i]);timingSession.samples.push({t:now,m:sum/gray.length});}
        previous=gray;
      }catch(e){timingSession=null;return;}
    }
    timingFrame=requestAnimationFrame(sample);
  }
  timingFrame=requestAnimationFrame(sample);
}
function matchMotion(samples,targets,beat,flowWindows=[]){
  if(samples.length<20||!targets.length)return {reason:'Not enough camera frames for timing feedback.'};
  const sorted=samples.map(s=>s.m).sort((a,b)=>a-b);
  const median=sorted[Math.floor(sorted.length*.5)],max=sorted[sorted.length-1];
  if((!flowWindows.length&&(max<2.3||max-median<.8))||(flowWindows.length&&max<.8))return {reason:'Not enough distinct motion changes to estimate timing. Try with good lighting and a steady camera.'};
  const threshold=Math.max(1.8,median+(max-median)*.23);
  const peaks=samples.filter((s,i)=>i>0&&i<samples.length-1&&s.m>=threshold&&s.m>=samples[i-1].m&&s.m>samples[i+1].m);
  const accepted=[];
  for(const p of peaks){const last=accepted[accepted.length-1];if(last&&p.t-last.t<.075){if(p.m>last.m)accepted[accepted.length-1]=p;}else accepted.push(p);}
  const tolerance=Math.min(.20,beat*.25),edges=[];
  targets.forEach((t,i)=>{if(flowWindows.some(w=>Math.abs(w.start-t)<.001))return;accepted.forEach((p,j)=>{const error=Math.abs(p.t-t);if(error<=tolerance)edges.push({i,j,error});});});
  edges.sort((a,b)=>a.error-b.error);
  const usedTargets=new Set(),usedPeaks=new Set();
  for(const edge of edges)if(!usedTargets.has(edge.i)&&!usedPeaks.has(edge.j)){usedTargets.add(edge.i);usedPeaks.add(edge.j);}
  // A sustained cue rewards motion across the window, not just sharp peaks.
  for(const w of flowWindows){
    const i=targets.findIndex(t=>Math.abs(t-w.start)<.001);if(i<0)continue;
    const threshold=Math.max(.8,Math.min(2.3,median*.65)),parts=Array.from({length:3},(_,k)=>samples.filter(s=>s.t>=w.start+(w.end-w.start)*k/3&&s.t<w.start+(w.end-w.start)*(k+1)/3));
    const moving=parts.map(p=>p.length>=2&&p.filter(s=>s.m>=threshold).length/p.length>=.5);
    if(moving[0]&&moving.filter(Boolean).length>=2)usedTargets.add(i);
  }
  return {matched:usedTargets.size,total:targets.length,percent:Math.round(100*usedTargets.size/targets.length),flow:flowWindows.length>0};
}
function finishTiming(){
  stopTiming();
  if(timingSession)timingResult=matchMotion(timingSession.samples,timingSession.targets,timingSession.beat,timingSession.flowWindows);
  timingSession=null;
}
function scorePresentation(){
  if(!completedTake)return {level:'practice',cheer:'GREAT EFFORT!',number:'',detail:'Take stopped early',shortTip:'Give it another go!',tip:'Finish the full eight-count to get feedback. Try again when you’re ready.'};
  if(!timingResult||!Number.isFinite(timingResult.percent))return {level:'practice',cheer:'NICE EFFORT!',number:'',detail:'Score unavailable',shortTip:'Keep moving. You’ve got this!',tip:timingResult?.reason||'Motion timing was turned off or could not be measured. Watch your video and try again.'};
  const score=timingResult.percent;
  return {level:score>=85?'high':score>=60?'mid':'practice',cheer:score>=85?'YOU SMASHED IT!':score>=60?'GREAT JOB!':'GREAT EFFORT!',number:score+'%',detail:timingResult.matched+' of '+timingResult.total+(timingResult.flow?' cues matched':' accents matched'),shortTip:score>=85?'SUPER AWESOME!':score>=60?'Keep catching those beats!':'Keep practicing. You’ve got this!',tip:score>=85?'Amazing timing! You caught most of the accents.':score>=60?'Great job! Listen closely and keep sharpening those hits.':'Great job giving it a go! Keep practicing, listen carefully, and try that beat again. You’ve got this!'};
}
function showTiming(){
  const box=$('timingResults'),advice=$('timingAdvice'),p=scorePresentation();box.replaceChildren();advice.replaceChildren();
  box.dataset.level=p.level;
  const cheer=document.createElement('strong'),number=document.createElement('span'),label=document.createElement('p');
  cheer.className='score-cheer';cheer.textContent=expressiveCheer(p);box.append(cheer);
  if(p.number){number.className='score-number';number.textContent=p.number;box.append(number);}
  label.className='score-label';label.textContent=p.number?'Estimated timing':p.detail;box.append(label);
  box.hidden=false;
  const tip=document.createElement('p');tip.textContent=p.tip;advice.append(tip);if(!battle&&completedTake){const progress=document.createElement('p');progress.textContent=soloPassed()?(Number($('level').value)===SOLO_MAX?(soloStartedAt===1?'You cleared all 50 levels!':'You cleared Level 50!'):'Level cleared! Your next challenge is unlocked.'):'Keep going! Score 85% or higher to clear this level. '+(!Number.isFinite(timingResult?.percent)?'A measured score is needed to advance.':'');advice.append(progress);}
  if(completedTake){
    const saved=document.createElement('p');saved.textContent=takeScoreEmbedded?'Your saved video includes the branded score reveal at the end.':'Score is displayed in this preview. This device did not support adding the score reveal to the video file.';advice.append(saved);
  }
  const branding=document.createElement('p');branding.textContent=takeLogoEmbedded?'Your saved video includes the official BEAT IQ 623 watermark inside the camera footage and branded footer.':'Official logo unavailable in this recording on this device. The preview is not proof of an embedded logo.';advice.append(branding);
  const caveat=document.createElement('p');caveat.textContent='Experimental motion-timing estimate, not a technique grade. '+(timingResult?.flow?'Sustained sounds use estimated motion coverage, not fluidity or creativity. ':'')+'Lighting, camera motion, movement size and device latency affect results.';advice.append(caveat);
  advice.hidden=false;
}
function completeChallenge(){
  completedTake=true;finishTiming();stopGeneratedAudio();
  const freestyleScore = freestyle && Number.isFinite(timingResult?.percent);
  const liveMessage = freestyle
    ? 'Freestyle complete. Review your recording and save it in My Videos.'
    : 'Great work! Recording stopped automatically. Review your score. Save your videos after the game.';
  if (freestyle && !freestyleScore) {
    finishRecording(liveMessage);
    return;
  }
  if(!brandedTrack||!brandCanvas||!brandDraw||mediaRecorder?.state!=='recording'){
    finishRecording(freestyleScore ? 'Your score is shown in the game. This recording could not include the score overlay.' : liveMessage);
    return;
  }
  try{
    // Freestyle keeps drawing live camera frames so the video includes the player's reaction.
    let frozen = null;
    if (!freestyleScore) {
      frozen=document.createElement('canvas');frozen.width=brandCanvas.width;frozen.height=brandCanvas.height;
      const fc=frozen.getContext('2d');if(!fc)throw Error('Canvas unavailable');
      fc.drawImage(brandCanvas,0,0);
    }
    const challengeLabel = freestyleScore ? freestyleTurnLabel() : 'LEVEL ' + $('level').value;
    brandOutro={frozen,presentation:{...scorePresentation(),challengeLabel},started:performance.now(),frames:0};
    brandDraw();
    syncUI();
    if (freestyleScore) $('outroPreview').closest('.camera-frame').scrollIntoView({block: 'center'});
    say('Great work! Adding your score reveal to the video…');
    outroTimer=setTimeout(()=>{
      outroTimer=0;takeScoreEmbedded=!!brandOutro&&brandOutro.frames>=12;
      finishRecording(takeScoreEmbedded?'Your video is ready with the score reveal. Review your score. Save your videos after the game.':'Video finished; the score is shown in the game. This device may not have captured the full score animation.');
    },freestyleScore ? 3000 : SCORE_REVEAL_MS);
  }catch(e){
    brandOutro=null;takeScoreEmbedded=false;finishRecording(freestyleScore ? 'Your score is shown in the game. The recording may not include the full score overlay.' : liveMessage);
  }
}
// Voice prompts use the same Web Audio clock and output as the beat. They are included in video audio.
const spokenVoiceBuffers=new Map();
function loadVoiceClip(key,rate,data){
  if(spokenVoiceBuffers.has(key))return spokenVoiceBuffers.get(key);
  const bytes=atob(data),buf=ctx.createBuffer(1,bytes.length,rate),samples=buf.getChannelData(0);
  for(let i=0;i<bytes.length;i++){
    const v=bytes.charCodeAt(i)/127.5-1;
    samples[i]=Math.sign(v)*Math.expm1(Math.abs(v)*Math.log(256))/255;
  }
  spokenVoiceBuffers.set(key,buf);return buf;
}
function speakVoiceClip(t,buffer){
  const source=ctx.createBufferSource(),gain=ctx.createGain();
  source.buffer=buffer;
  gain.gain.value=.9;source.connect(gain);gain.connect(beatOutput);source.start(t);nodes.push(source);
}
function readyVoice(t){
  const isGroup=!!battle?.teamSize;
  const player = battle ? battle.turn + 1 : freestyle?.players > 1 ? freestyle.player : null;
  const key = isGroup ? 'ready' + player : player ? 'coach-player-' + player : 'coach-solo';
  const buffer=loadVoiceClip(key,12000,isGroup?coachGroupVoiceData[key]:beatPlayerVoiceData[key]);
  speakVoiceClip(t,buffer);
  return buffer.duration+.18;
}
const countdownMode = $('countdownMode');
const countdownPreferenceKey = 'beat-iq-countdown-mode';
try {
  if (localStorage.getItem(countdownPreferenceKey) === 'beats') countdownMode.value = 'beats';
} catch {}
countdownMode.addEventListener('change', () => {
  try { localStorage.setItem(countdownPreferenceKey, countdownMode.value); } catch {}
});

function scheduleCountIn(start, count, beat) {
  for (let index = 0; index < count; index++) sound(start + index * beat, 'click');
}

function scheduleChallenge(run){
  const beat = freestyle ? freestyle.beat : 60 / Number($('tempo').value);
  const phraseBeats = freestyle ? freestyle.phraseBeats : 8;
  const announceReady = countdownMode.value === 'voice';
  const lead = freestyle || $('lead').checked ? 4 : 0;
  const repeatLead=4;
  const promptStart=ctx.currentTime+.12;
  const start = promptStart + (announceReady ? readyVoice(promptStart) : 0);
  const repeatPrompt = lead + phraseBeats;
  const repeatAnnouncement = announceReady ? readyVoice(start + repeatPrompt * beat) : 0;
  const repeatCountIn = repeatPrompt + repeatAnnouncement / beat;
  const moveStart = repeatCountIn + repeatLead;
  const total = moveStart + phraseBeats;
  const speakerDelay = Number($('beatDelay').value) / 1000;
  const timingStart = start + speakerDelay;
  if (freestyle?.players > 1) {
    const danceStart = timingStart + moveStart * beat;
    const beats = Array.from({length: phraseBeats}, (_, index) => danceStart + index * beat);
    startTiming(danceStart, timingStart + total * beat, beats, beat);
  } else if (!freestyle && $('motionOpt').checked) {
    const flowWindows=pattern.filter(p=>p[3]>0).map(p=>({start:timingStart+(moveStart+p[0])*beat,end:timingStart+(moveStart+p[0]+p[3])*beat}));
    startTiming(timingStart+moveStart*beat,timingStart+total*beat,[...new Set(pattern.map(p=>p[0]))].map(a=>timingStart+(moveStart+a)*beat),beat,flowWindows);
  }
  scheduleCountIn(start, lead, beat);
  scheduleCountIn(start + repeatCountIn * beat, repeatLead, beat);
  if (freestyle) {
    playSongExcerpt(start + lead * beat);
    playSongExcerpt(start + moveStart * beat);
  } else {
    for(const [i,type,pitch,length] of pattern){
      sound(start+(lead+i)*beat,type,pitch,length?length*beat:undefined);
      sound(start+(moveStart+i)*beat,type,pitch,length?length*beat:undefined);
    }
  }
  const later=(offset,work)=>{const target=timingStart+offset*beat;const check=()=>{if(run!==recordSequence||!busy||mediaRecorder?.state!=='recording')return;const remaining=target-ctx.currentTime;if(remaining>.012){timers.push(setTimeout(check,Math.max(15,remaining*1000)));return;}work();};timers.push(setTimeout(check,Math.max(0,(target-ctx.currentTime)*1000)));};
  const player = battle ? competitorLabel(battle.turn) : freestyle?.players > 1 ? freestylePlayer() : '';
  const readyMessage = player ? player + ', are you ready?' : 'Are you ready?';
  stage('stepReady');say(readyMessage);
  for(let i=0;i<lead;i++)later(i,()=>{highlight(4+i);say('Get ready · '+(5+i));});
  later(lead,()=>{stage('stepListen');say('LISTEN — react naturally and remember the sounds. Recording is on.');});
  for(let i=0;i<phraseBeats;i++)later(lead+i,()=>highlight(i % 8));
  if (announceReady) later(repeatPrompt, () => {
    stage('stepReady');
    highlight(-1);
    say(readyMessage);
  });
  for(let i=0;i<repeatLead;i++)later(repeatCountIn+i,()=>{stage('stepReady');highlight(4+i);say('YOUR TURN · '+(5+i));});
  later(moveStart,()=>{stage('stepMove');say(freestyle ? 'FREESTYLE — dance to the same excerpt!' : 'MATCH — the same sounds are playing again. Show your moves!');});
  for(let i=0;i<phraseBeats;i++)later(moveStart+i,()=>highlight(i % 8));
  later(total+.15,completeChallenge);
}
async function playAndRecord(){
  if(busy||startingPlay||cameraPending||takeBlob||(battle&&battle.done)||(!battle&&soloFinished)||freestyle?.done)return;
  const run=++playSequence;startingPlay=true;syncUI();say('Starting camera and preparing the beat…');
  try{
    ctx=ctx||new(window.AudioContext||window.webkitAudioContext)();
    const audioReady=ctx.resume().then(()=>true,()=>false);
    if(readyCamera()&&cameraLandscape!==landscapeMode())releaseCamera();
    const cameraReady=readyCamera()||await openCamera();
    if(run!==playSequence||hiddenPage){releaseCamera();return;}
    if(!cameraReady)return;
    if(!await audioReady){releaseCamera();say('Audio could not start. Press Play & Record again.');return;}
    if(run!==playSequence||hiddenPage){releaseCamera();return;}
    await beginRecording();
  }catch(e){releaseCamera();say('Could not start: '+e.message);}
  finally{startingPlay=false;syncUI();}
}
async function beginRecording(){
  if(busy||!readyCamera()||takeBlob)return;
  const run=++recordSequence;completedTake=false;timingResult=null;takeScoreEmbedded=false;takeLogoEmbedded=false;busy=true;syncUI();stopGeneratedAudio();
  say('Preparing your beat and camera…');
  try{
    ctx=ctx||new(window.AudioContext||window.webkitAudioContext)();
    await ctx.resume();if(run!==recordSequence||!busy)return;
    initBeatOutput();
    if(!musicCapture)throw new Error('This browser cannot record the beat audio.');
    if(!noise){noise=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*.2),ctx.sampleRate);let d=noise.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;}
    const logo=$('videoBrandLogo');if(!logo.complete&&typeof logo.decode==='function')await Promise.race([logo.decode().catch(()=>{}),new Promise(resolve=>setTimeout(resolve,1200))]);if(run!==recordSequence||!busy)return;
    capturedStream=new MediaStream([makeBrandedVideoTrack(),...musicCapture.stream.getAudioTracks()]);
    if(!capturedStream.getAudioTracks().length)throw new Error('Beat audio is unavailable.');
    const mime=selectMime();
    try{const options={videoBitsPerSecond:1100000,audioBitsPerSecond:96000};if(mime)options.mimeType=mime;mediaRecorder=new MediaRecorder(capturedStream,options);}
    catch(e){mediaRecorder=new MediaRecorder(capturedStream);}
    const recorder=mediaRecorder;const chunks=[];
    let finalMessage='Watch your take, save it, or try again.';
    recorder.addEventListener('dataavailable',e=>{if(e.data.size)chunks.push(e.data);});
    recorder.addEventListener('error',()=>{completedTake=false;takeScoreEmbedded=false;finalMessage='Recording encountered an error. Try again.';finishRecording(finalMessage);});
    recorder.addEventListener('stop',()=>{
      if(!recorder.stopRequested){completedTake=false;takeScoreEmbedded=false;stopGeneratedAudio();stopTiming();timingSession=null;finalMessage='Recording stopped before the challenge finished. Please try again.';}
      const type=chunks[0]?.type||recorder.mimeType||mime||'video/webm';
      if(chunks.length&&run===recordSequence){
        takeBlob=new Blob(chunks,{type});takeUrl=URL.createObjectURL(takeBlob);
        $('takePreview').src=takeUrl;releaseCamera();
        if (freestyle && completedTake) {
          galleryClips.push({id: ++gallerySequence, freestyle: true, label: freestylePlayer(), round: freestyle.round,
            attempt: ++freestyle.attempt, score: timingResult?.percent, embedded: takeScoreEmbedded, logo: takeLogoEmbedded, blob: takeBlob});
          renderGallery();
        } else if(!battle&&completedTake){soloAttempted=Math.max(soloAttempted,Number($('level').value));if(soloPassed())soloCompleted=Math.max(soloCompleted,Number($('level').value));archiveSoloTake();}
        say(recorder.finalMessage||finalMessage);if(!freestyle)showTiming();
      }else if(run===recordSequence){releaseCamera();say('No video was captured. Please try again.');}
      if(mediaRecorder===recorder){stopBranding();mediaRecorder=null;capturedStream=null;busy=false;stage('stepReady');syncUI();}
    });
    recorder.addEventListener('start',()=>{
      if(run!==recordSequence||!busy||recorder.state!=='recording')return;
      if(battle)battle.started=true;syncUI();
      try{scheduleChallenge(run);}catch(e){finishRecording('Beat could not play. Please try again.');}
    });
    recorder.start();
  }catch(e){
    stopGeneratedAudio();stopBranding();releaseCamera();mediaRecorder=null;capturedStream=null;busy=false;stage('stepReady');syncUI();
    say('Could not record: '+e.message);
  }
}
function finishRecording(message){
  if(outroTimer)clearTimeout(outroTimer);outroTimer=0;
  stopGeneratedAudio();stopTiming();timingSession=null;
  const r=mediaRecorder;
  if(r&&r.state!=='inactive'){r.finalMessage=message;r.stopRequested=true;try{r.stop();}catch(e){stopBranding();busy=false;mediaRecorder=null;capturedStream=null;syncUI();say('Recording stopped unexpectedly.');}}
  else if(!r){recordSequence++;busy=false;syncUI();say(message);}
  // If inactive already, the pending stop event owns the review state.
}
// Session-only clip gallery. No upload, database, or persistent browser storage.
let galleryClips=[],gallerySelected=new Set(),gallerySequence=0,galleryPreviewUrl=null,galleryCurrentId=null,galleryZipBlob=null,galleryZipSignature='',galleryZipBuilding=false,galleryZipGeneration=0;
const galleryAllDownload=createAllVideoDownload($('gallerySaveAllVideos'),$('galleryAllVideosStatus'),galleryFilename,'BEAT-IQ-623-All-Videos.zip');
function galleryReady(){return freestyle ? freestyle.done || galleryClips.length > 0 : battle ? !!battle.done : soloFinished;}
function galleryClipTitle(clip){if (clip.freestyle) return 'Freestyle · '+clip.label+' · Round '+clip.round+' · Take '+clip.attempt;return clip.solo?'Level '+clip.level+' · Attempt '+clip.attempt:clip.label+' · Round '+clip.round;}
function clearGalleryPreview(){
  const video=$('galleryPreview');video.pause();video.removeAttribute('src');video.load();video.hidden=true;
  $('galleryPreviewLabel').hidden=true;
  if(galleryPreviewUrl)URL.revokeObjectURL(galleryPreviewUrl);galleryPreviewUrl=null;
}
function updateGallerySelection(){
  galleryAllDownload.update(galleryReady()?galleryClips:[]);
  const count=gallerySelected.size;
  $('gallerySaveSelected').disabled=!count;
  $('gallerySaveSelected').textContent=count?'Save next selected ('+count+')':'Save next selected';
  $('gallerySelectAll').disabled=!galleryClips.length;
  $('gallerySelectAll').textContent=count===galleryClips.length&&count?'Clear selection':'Select all';
  const signature=selectedGallerySignature();if(signature!==galleryZipSignature){galleryZipBlob=null;galleryZipSignature='';}
  $('gallerySaveAllSelected').disabled=!count||galleryZipBuilding;$('gallerySaveAllSelected').textContent=galleryZipBuilding?'Preparing ZIP…':galleryZipBlob?'Download selected ZIP ('+count+')':'Save all selected ('+count+')';
}
function renderGallery(){
  const list=$('galleryList');list.replaceChildren();
  $('videoGallery').hidden=!galleryReady();
  $('galleryEndGame').hidden = freestyle?.players > 1 && !freestyle.done;
  $('galleryIntro').textContent=freestyle ? (freestyle.done ? 'Save your recordings here before you finish and end the game.' : 'Your freestyle recordings are ready to save.') :battle?'Champion revealed! Choose your favorite recordings to save.':'Your solo challenge recordings are ready! Choose your favorite attempts to save.';
  const picker=$('galleryPicker');picker.replaceChildren();
  if(!galleryReady()){galleryCurrentId=null;picker.disabled=true;updateGallerySelection();return;}
  $('viewAchievementVideos').disabled = !galleryClips.length;
  $('galleryCount').textContent=galleryClips.length+' video'+(galleryClips.length===1?'':'s')+' available';
  picker.disabled=!galleryClips.length;
  if(!galleryClips.some(c=>c.id===galleryCurrentId))galleryCurrentId=galleryClips[0]?.id??null;
  for(const clip of galleryClips){const option=document.createElement('option');option.value=String(clip.id);option.textContent=galleryClipTitle(clip)+(Number.isFinite(clip.score)?' · '+clip.score+'%':clip.freestyle?'':' · No score');picker.append(option);}
  if(galleryCurrentId!==null)picker.value=String(galleryCurrentId);
  if(!galleryClips.length){const option=document.createElement('option');option.textContent='No recordings available';picker.append(option);const p=document.createElement('p');p.className='sub';p.textContent='No completed challenge recordings are available.';list.append(p);}
  for(const clip of galleryClips.filter(c=>c.id===galleryCurrentId)){
    const card=document.createElement('article');card.className='gallery-card';
    const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=gallerySelected.has(clip.id);check.onchange=()=>{if(check.checked)gallerySelected.add(clip.id);else gallerySelected.delete(clip.id);updateGallerySelection();};
    const name=document.createElement('span');name.textContent=galleryClipTitle(clip);label.append(check,name);card.append(label);
    const detail=document.createElement('p');detail.className='sub';detail.textContent=(Number.isFinite(clip.score)?'Score: '+clip.score+'%':'No timing score')+(!clip.solo&&clip.level?' · Level '+clip.level:'')+(clip.solo?(clip.score>=SOLO_PASS?' · Level cleared':' · Practice attempt'):'')+(battle?.done&&clip.round>battle.completedRounds?' · Unfinished round, not counted':clip.embedded?' · Score in video':'')+(clip.logo?' · Official logo':' · Logo unavailable');card.append(detail);
    const actions=document.createElement('div');actions.className='gallery-actions';
    for(const [word,action,cls] of [['Preview',()=>previewGalleryClip(clip),''],['Save',()=>saveGalleryClip(clip),'save-clip'],['Share',()=>shareGalleryClip(clip),''],['Remove',()=>removeGalleryClip(clip),'']]){
      const btn=document.createElement('button');btn.type='button';btn.textContent=word;btn.className=cls;btn.onclick=action;if(word==='Share')btn.disabled=!$('galleryShareEligibility').value;actions.append(btn);
    }
    card.append(actions);list.append(card);
  }
  updateGallerySelection();
}
function archiveSoloTake(){
  if(battle||!takeBlob||!completedTake||galleryClips.some(c=>c.blob===takeBlob))return;
  const level=Number($('level').value),attempt=1+galleryClips.filter(c=>c.solo&&c.level===level).length;
  galleryClips.push({id:++gallerySequence,solo:true,level,attempt,score:timingResult?.percent,embedded:takeScoreEmbedded,logo:takeLogoEmbedded,blob:takeBlob});
  renderGallery();
}
function archiveBattleTake(){
  if(!battle||!takeBlob||galleryClips.some(c=>c.blob===takeBlob))return;
  galleryClips.push({id:++gallerySequence,label:competitorLabel(battle.turn),round:battle.round,level:battleLevelForRound(battle.startedAt,battle.round),score:timingResult?.percent,embedded:takeScoreEmbedded,logo:takeLogoEmbedded,blob:takeBlob});
  renderGallery();
}
function previewGalleryClip(clip){
  if(!galleryReady())return;clearGalleryPreview();const video=$('galleryPreview');galleryPreviewUrl=URL.createObjectURL(clip.blob);video.src=galleryPreviewUrl;video.hidden=false;
  $('galleryPreviewLabel').textContent=galleryClipTitle(clip);$('galleryPreviewLabel').hidden=false;video.scrollIntoView({block:'center'});
}
function selectedGallerySignature(){return galleryClips.filter(c=>gallerySelected.has(c.id)).map(c=>c.id).join(',');}
function galleryFilename(clip){const ext=clip.blob.type.includes('mp4')?'mp4':'webm';return 'BEAT-IQ-623-'+(clip.freestyle?'Freestyle-'+clip.label.replaceAll(' ','-')+'-Round-'+clip.round+'-Take-'+clip.attempt:clip.solo?'Level-'+clip.level+'-Attempt-'+clip.attempt:clip.label.replaceAll(' ','-')+'-Round-'+clip.round)+'.'+ext;}
// Build an uncompressed local ZIP. Videos remain separate original files within a single download.
const zipCRCtable=Uint32Array.from({length:256},(_,n)=>{let c=n;for(let i=0;i<8;i++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1);return c>>>0;});
function zipCRC32(bytes){let crc=0xffffffff;for(let i=0;i<bytes.length;i++)crc=zipCRCtable[(crc^bytes[i])&255]^(crc>>>8);return (crc^0xffffffff)>>>0;}
async function makeSelectedZip(clips,onProgress=()=>{},filename=galleryFilename){
 const encoder=new TextEncoder(),parts=[],central=[];let offset=0,centralSize=0;
 if(!clips.length||clips.length>65535||clips.reduce((n,c)=>n+c.blob.size+512,0)>=0xffffffff)throw Error('Select a smaller batch of videos.');
 const now=new Date(),date=((Math.max(1980,Math.min(2107,now.getFullYear()))-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate(),time=(now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1);
 for(let i=0;i<clips.length;i++){
  const clip=clips[i],name=encoder.encode(filename(clip)),size=clip.blob.size,crc=zipCRC32(new Uint8Array(await clip.blob.arrayBuffer()));
  const local=new Uint8Array(30+name.length),l=new DataView(local.buffer);
  l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint16(10,time,true);l.setUint16(12,date,true);l.setUint32(14,crc,true);l.setUint32(18,size,true);l.setUint32(22,size,true);l.setUint16(26,name.length,true);local.set(name,30);
  parts.push(local,clip.blob);
  const cd=new Uint8Array(46+name.length),d=new DataView(cd.buffer);
  d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x800,true);d.setUint16(12,time,true);d.setUint16(14,date,true);d.setUint32(16,crc,true);d.setUint32(20,size,true);d.setUint32(24,size,true);d.setUint16(28,name.length,true);d.setUint32(42,offset,true);cd.set(name,46);central.push(cd);
  offset+=local.length+size;centralSize+=cd.length;onProgress(i+1,clips.length);
 }
 if(offset+centralSize+22>=0xffffffff)throw Error('Select a smaller batch of videos.');
 const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,clips.length,true);e.setUint16(10,clips.length,true);e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);
 return new Blob([...parts,...central,end],{type:'application/zip'});
}
// Prepare a local archive before the tap so the actual download runs in a
// user gesture, including on browsers that expire activation during ZIP work.
function createAllVideoDownload(button, status, filename, archiveName) {
  let clips=[], archive=null, generation=0, preparing=false;
  function render(){
    button.disabled=!clips.length||preparing;
    button.textContent=preparing?'Preparing all videos…':clips.length?'Save All Videos ('+clips.length+')':'Save All Videos';
  }
  function download(){
    if(!archive||!clips.length)return;
    const url=URL.createObjectURL(archive),link=document.createElement('a');
    link.href=url;link.download=archiveName;document.body.append(link);
    link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    status.textContent='Download requested. Open Files > Downloads and tap the ZIP to extract every video.';
  }
  async function prepare(downloadWhenReady=false){
    if(preparing||!clips.length)return;
    const run=++generation, snapshot=clips.slice();
    preparing=true;archive=null;render();
    status.textContent='Preparing '+snapshot.length+' recordings…';
    try{
      const names=new Map(),used=new Set();
      snapshot.forEach(clip=>{
        const original=filename(clip);let name=original,n=2;
        const dot=original.lastIndexOf('.'),stem=dot<0?original:original.slice(0,dot),ext=dot<0?'':original.slice(dot);
        while(used.has(name))name=stem+'-'+(n++)+ext;
        used.add(name);names.set(clip,name);
      });
      const zip=await makeSelectedZip(snapshot,(done,total)=>{
        if(run!==generation)throw Error('Gallery changed');
        status.textContent='Preparing '+done+' of '+total+' recordings…';
      },clip=>names.get(clip));
      if(run!==generation)return;
      archive=zip;
      status.textContent='All '+snapshot.length+' recordings are ready to save in one ZIP.';
      if(downloadWhenReady&&navigator.userActivation?.isActive)download();
    }catch(e){
      if(run===generation)status.textContent='Could not prepare all videos. Tap Save All Videos to retry, or save clips individually.';
    }finally{
      if(run===generation){preparing=false;render();}
    }
  }
  button.onclick=()=>{if(archive)download();else prepare(true);};
  render();
  return {
    update(next){
      if(next.length===clips.length&&next.every((clip,i)=>clip===clips[i]))return;
      generation++;clips=next.slice();archive=null;preparing=false;
      status.textContent='';render();
      if(clips.length)prepare();
    }
  };
}
function downloadSelectedZip(){
 if(!galleryReady()||!galleryZipBlob||galleryZipSignature!==selectedGallerySignature())return;
 const url=URL.createObjectURL(galleryZipBlob),a=document.createElement('a');a.href=url;a.download='BEAT-IQ-623-Selected-Videos.zip';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
 $('galleryStatus').textContent='ZIP download requested. Open Files > Downloads and tap the ZIP to extract your selected videos.';
}
async function saveAllSelected(){
 if(!galleryReady()||galleryZipBuilding||!gallerySelected.size)return;
 const signature=selectedGallerySignature();if(galleryZipBlob&&signature===galleryZipSignature){downloadSelectedZip();return;}
 const selected=galleryClips.filter(c=>gallerySelected.has(c.id));if(!selected.length)return;
 const generation=++galleryZipGeneration;galleryZipBuilding=true;updateGallerySelection();$('galleryStatus').textContent='Preparing '+selected.length+' selected recordings…';
 try{
  const blob=await makeSelectedZip(selected,(done,total)=>{if(generation!==galleryZipGeneration)throw Error('Game ended');$('galleryStatus').textContent='Preparing '+done+' of '+total+' recordings…';});
  if(generation!==galleryZipGeneration||!galleryReady())return;
  if(signature!==selectedGallerySignature()){$('galleryStatus').textContent='Selection changed. Tap Save all selected to prepare your new selection.';return;}
  galleryZipBlob=blob;galleryZipSignature=signature;
  if(navigator.userActivation?.isActive)downloadSelectedZip();
  else $('galleryStatus').textContent='Your ZIP is ready. Tap Download selected ZIP to save it.';
 }catch(e){if(generation===galleryZipGeneration)$('galleryStatus').textContent='Could not prepare all selected recordings. Try a smaller selection or save them individually.';}
 finally{if(generation===galleryZipGeneration){galleryZipBuilding=false;updateGallerySelection();}}
}
$('gallerySaveAllSelected').onclick=saveAllSelected;
function saveGalleryClip(clip){
  if(!galleryReady())return;
  const ext=clip.blob.type.includes('mp4')?'mp4':'webm',url=URL.createObjectURL(clip.blob),a=document.createElement('a');
  a.href=url;a.download=galleryFilename(clip);
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
  gallerySelected.delete(clip.id);renderGallery();$('galleryStatus').textContent='Download requested for '+galleryClipTitle(clip)+'. Check your device downloads.';
}
async function shareGalleryClip(clip){
  if(!galleryReady()||!$('galleryShareEligibility').value)return;
  const file=new File([clip.blob],galleryFilename(clip),{type:clip.blob.type});const data={files:[file],title:'BEAT IQ 623',text:challengeCaption};
  if(navigator.share&&navigator.canShare?.({files:[file]})){try{await navigator.share(data)}catch(e){if(e.name!=='AbortError')$('galleryStatus').textContent='Share unavailable. Save the video and share it from your device.';}}else $('galleryStatus').textContent='Save the video and share it from your device.';
}
$('galleryShareEligibility').onchange=renderGallery;
$('galleryPicker').onchange=()=>{const id=Number($('galleryPicker').value);if(galleryClips.some(c=>c.id===id)){clearGalleryPreview();galleryCurrentId=id;renderGallery();}};
$('nextFreestyleTurn').onclick=nextFreestyleTurn;
$('finishFreestyleEarly').onclick=finishFreestyleEarly;
$('replayFreestyleWinner').onclick=playChampion;
$('freestylePlayers').onchange=updateFreestyleRoundsInput;
updateFreestyleRoundsInput();
$('galleryEndGame').onclick=()=>{if(galleryReady())returnToModes();};
function removeGalleryClip(clip){
  if(!window.confirm('Remove this temporary video from the gallery? Save a copy first if you want to keep it.'))return;
  clearGalleryPreview();galleryClips=galleryClips.filter(c=>c.id!==clip.id);gallerySelected.delete(clip.id);renderGallery();
}
function clearGallery(){
  clearGalleryPreview();galleryClips=[];gallerySelected.clear();gallerySequence=0;galleryCurrentId=null;galleryZipGeneration++;galleryZipBlob=null;galleryZipSignature='';galleryZipBuilding=false;$('galleryShareEligibility').value='';$('galleryStatus').textContent='';renderGallery();
}
$('gallerySelectAll').onclick=()=>{if(gallerySelected.size===galleryClips.length)gallerySelected.clear();else galleryClips.forEach(c=>gallerySelected.add(c.id));renderGallery();};
$('gallerySaveSelected').onclick=()=>{const clip=galleryClips.find(c=>gallerySelected.has(c.id));if(clip){if(galleryCurrentId!==clip.id){clearGalleryPreview();galleryCurrentId=clip.id;}saveGalleryClip(clip);}};
function takeFile(){
  if(!takeBlob)return null;
  const ext=takeBlob.type.includes('mp4')?'mp4':'webm';
  return new File([takeBlob],'BEAT-IQ-623-'+Date.now()+'.'+ext,{type:takeBlob.type});
}
function saveVideo(){
  if(!takeBlob||!galleryReady())return;
  const file=takeFile(),a=document.createElement('a');
  a.href=takeUrl;a.download=file.name;document.body.append(a);a.click();a.remove();
  say('Video download requested. Check your device downloads.');
}
async function shareVideo(){
  if(!takeBlob||!galleryReady()||!$('shareEligibility').value)return;
  const file=takeFile(),data={files:[file],title:'BEAT IQ 623',text:challengeCaption};
  if(navigator.share&&navigator.canShare?.({files:[file]})){
    try{await navigator.share(data);say('Share sheet closed.');}catch(e){if(e.name!=='AbortError')say('Sharing unavailable. Save the video and share manually with permission.');}
  }else say('Direct video sharing is unavailable here. Save your video and share it manually with permission.');
}
try{const v=Number(localStorage.getItem('beat-iq-volume'));if(v>=20&&v<=200)$('beatVolume').value=String(v)}catch{}
$('beatVolume').oninput=()=>{applyBeatVolume();try{localStorage.setItem('beat-iq-volume',$('beatVolume').value)}catch{}};applyBeatVolume();
const delaySetting = $('beatDelay');
try {
  const delay = Number(localStorage.getItem('beat-iq-speaker-delay'));
  if (delay >= 0 && delay <= 400) delaySetting.value = String(delay);
} catch {}
$('beatDelayValue').textContent = delaySetting.value+' ms';
delaySetting.oninput = () => {
  $('beatDelayValue').textContent = delaySetting.value+' ms';
  try { localStorage.setItem('beat-iq-speaker-delay',delaySetting.value); } catch {}
};
$('play').onclick=playAndRecord;
$('finishTake').onclick=()=>finishRecording('Recording stopped. Review your take.');
function focusPlay(){const button=$('play');$('recordChallenge').scrollIntoView({block:'start'});button.focus({preventScroll:true});}
$('redoTake').onclick=()=>{clearTake();releaseCamera();syncUI();say('Same beat ready. Press Play & Record to try again.');focusPlay();};
$('discardTake').onclick = () => {
  if (freestyle) {
    const clip = galleryClips.find(item => item.blob === takeBlob);
    if (clip) {
      if (!window.confirm('Delete this freestyle recording from My Videos?')) return;
      clearGalleryPreview();
      galleryClips = galleryClips.filter(item => item.id !== clip.id);
      gallerySelected.delete(clip.id);
      renderGallery();
    }
  }
  clearTake();
  releaseCamera();
  syncUI();
  say('Take deleted. Press Play & Record for a new take.');
  focusPlay();
};
$('shareEligibility').onchange=syncUI;
$('nextRound').onclick=()=>{clearTake();stop();generate();syncUI();say('New round ready! Press Play & Record.');focusPlay();};
$('advanceLevel').onclick=()=>{if(battle||soloFinished||!completedTake||!takeBlob||busy)return;const passed=soloPassed(),current=Number($('level').value);if(passed&&current>=SOLO_MAX){finishSolo();return;}clearTake();stop();setSoloLevel(passed?current+1:current);say(passed?'Level '+$('level').value+' unlocked! Press Play & Record.':'Stay on Level '+current+' and keep practicing. Score 85% or higher to unlock the next level!');focusPlay();};
function setSoloLevel(level){$('level').value=String(level);$('tempo').value=String(90+Math.max(0,level-10));$('bpm').value=$('tempo').value;generate();syncUI();}
function drawSoloAchievement(){
 const canvas=$('achievementCard'),c=canvas.getContext('2d');if(!c)return;
 const w=1080,h=1350;canvas.width=w;canvas.height=h;
 const bg=c.createLinearGradient(0,0,w,h);bg.addColorStop(0,'#271b08');bg.addColorStop(.5,'#10101b');bg.addColorStop(1,'#060608');c.fillStyle=bg;c.fillRect(0,0,w,h);
 c.strokeStyle='#e6bd52';c.lineWidth=8;c.strokeRect(35,35,w-70,h-70);
 c.save();c.translate(540,675);for(let i=0;i<32;i++){c.rotate(Math.PI/16);c.fillStyle=i%2?'#ffcf4d13':'#e9a64b27';c.beginPath();c.moveTo(110,0);c.lineTo(780,-17);c.lineTo(780,17);c.fill();}c.restore();
 const logo=$('videoBrandLogo');if(logo?.complete&&logo.naturalWidth)c.drawImage(logo,430,75,220,220);
 c.textAlign='center';c.fillStyle='#f1cf72';c.font='900 54px system-ui';c.fillText('BEAT IQ 623',540,365,920);
 c.fillStyle='#fff';c.font='italic 900 66px system-ui';c.fillText('CONGRATULATIONS!',540,500,950);
 c.font='800 40px system-ui';c.fillText(soloCompleted?'I CLEARED':'I REACHED',540,583);
 c.font='italic 950 200px system-ui';c.strokeStyle='#130d06';c.lineWidth=15;c.strokeText('LEVEL '+(soloCompleted||soloAttempted),540,795,970);c.fillStyle='#ffda68';c.fillText('LEVEL '+(soloCompleted||soloAttempted),540,795,970);
 c.fillStyle='#fff';c.font='700 49px system-ui';c.fillText(soloTier(soloCompleted||soloAttempted),540,900,960);
 c.font='700 40px system-ui';c.fillText('Started at Level '+soloStartedAt,540,974,950);
 c.font='600 35px system-ui';const cleared=soloClearedCount();c.fillText(cleared+' level'+(cleared===1?'':'s')+' cleared this run',540,1023,950);
 c.fillStyle='#fff';c.font='500 33px system-ui';c.fillText('Highest level reached: '+soloHighestReached(),540,1072,950);
 c.fillStyle='#f1cf72';c.font='700 39px system-ui';c.fillText('#BeatIQ623  #BeatIQChallenge',540,1160,950);
 c.font='500 27px system-ui';c.fillText('Hear it. Feel it. Move it.',540,1225);
}
function finishSolo(){if(battle||busy||startingPlay||cameraPending||!soloAttempted||soloFinished)return;archiveSoloTake();soloFinished=true;stop();releaseCamera();clearTake();$('soloCongratulations').textContent=soloCompleted?'Congratulations! You cleared Level '+soloCompleted+'!':'Great effort! You reached Level '+soloAttempted+'. Keep practicing!';$('soloRunSummary').textContent='Started at Level '+soloStartedAt+' · Highest level reached: '+soloHighestReached()+' · '+soloClearedCount()+' cleared this run';drawSoloAchievement();syncUI();renderGallery();say('Amazing work! Scroll below your achievement to save your videos before you leave.');$('soloResult').scrollIntoView({block:'start'});if(galleryClips.length&&ctx&&beatOutput){const reminderToken=token;ctx.resume().then(()=>{if(!soloFinished||token!==reminderToken)return;const reminder=loadVoiceClip('gallery-reminder',12000,galleryVoiceReminder);speakVoiceClip(ctx.currentTime+.1,reminder);}).catch(()=>{});}}
function achievementFile(){return new Promise(resolve=>$('achievementCard').toBlob(blob=>resolve(blob?new File([blob],'BEAT-IQ-623-Start-'+soloStartedAt+'-Level-'+(soloCompleted||soloAttempted)+'.png',{type:'image/png'}):null),'image/png'));}
$('finishSolo').onclick=finishSolo;
$('viewAchievementVideos').onclick = () => {
  const gallery = $('videoGallery');
  if (gallery.hidden || !galleryClips.length) return;
  gallery.scrollIntoView({block: 'start'});
  $('galleryPicker').focus({preventScroll: true});
};
$('saveAchievement').onclick=async()=>{const file=await achievementFile();if(!file)return;const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),15000);};
$('achievementEligibility').onchange=()=>{$('shareAchievement').disabled=!$('achievementEligibility').value;};
$('shareAchievement').onclick=async()=>{if(!$('achievementEligibility').value)return;const file=await achievementFile();if(!file)return;const data={files:[file],title:'BEAT IQ 623',text:'I started at Level '+soloStartedAt+', reached Level '+soloHighestReached()+', and cleared '+soloClearedCount()+' level(s) this run in BEAT IQ 623! #BeatIQ623 #BeatIQChallenge'};if(navigator.share&&navigator.canShare?.({files:[file]})){try{await navigator.share(data)}catch(e){if(e.name!=='AbortError')say('Save your achievement and share it from your device.');}}else say('Save your achievement and share it from your device.');};
 // Local multiplayer: unique timing per player per round, one scored take per player.
function competitorLabel(index,b=battle){return (b?.teamSize?'Group ':'Player ')+(index+1);}
function battleSetup(value){
  if(value==='group222')return {players:3,teamSize:2};
  if(value==='team2'||value==='team3')return {players:2,teamSize:Number(value.slice(-1))};
  return {players:Number(value),teamSize:0};
}
function winnerIndices(b){const best=Math.max(...b.totals);return b.totals.flatMap((s,i)=>s===best?[i]:[]);}
let battleRevealTimeout;
$('battleReveal').addEventListener('close', () => {
  clearTimeout(battleRevealTimeout);
  const video=$('battleRevealVideo');
  video.onended=video.onerror=null;
  video.pause();
  video.removeAttribute('src');
  video.load();
  $('battleReveal').classList.remove('playing-winner-video');
  if (battle?.done) $('replayChampion').focus({preventScroll:true});
});
function showBattleReveal(){
  if(!battle?.done)return;
  const dialog=$('battleReveal');
  const winners=winnerIndices(battle);
  const tied=winners.length>1;
  const isGroup=Boolean(battle.teamSize);
  const prefix=tied?coachChampionVoiceData['coach-winner-tie']:isGroup?coachGroupVoiceData['group-winner-prefix']:coachChampionVoiceData['coach-winner-player'];
  const delay=tied?1.03:1.22+(prefix.length*.75-(prefix.match(/=*$/)[0].length))/12000;
  $('battleRevealHeading').textContent=tied?'It’s a tie!':competitorLabel(winners[0])+' wins!';
  $('battleRevealNames').textContent=tied?winners.map(index=>competitorLabel(index)).join(' & '):'';
  $('battleRevealNames').hidden=!tied;
  $('battleRevealScore').textContent=battle.totals[winners[0]]+' / '+(battle.completedRounds*100)+' points';
  dialog.style.setProperty('--reveal-delay',delay+'s');
  if(!dialog.open)dialog.showModal();
  clearTimeout(battleRevealTimeout);
  const winnerNumber=winners[0]+1;
  const video=$('battleRevealVideo');
  const fallback=()=>{
    clearTimeout(battleRevealTimeout);
    const wasPlaying=dialog.classList.contains('playing-winner-video');
    dialog.classList.remove('playing-winner-video');
    if(wasPlaying){
      video.onended=video.onerror=null;
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
    battleRevealTimeout=setTimeout(()=>{if(dialog.open)dialog.close();},5000);
    playChampion();
  };
  if(tied || (isGroup && winnerNumber>2)){
    fallback();
    return;
  }
  stop();
  const clipPath='./winner-clips/'+(isGroup?'Group':'Player')+'-'+winnerNumber+'-Wins.mp4';
  dialog.classList.add('playing-winner-video');
  video.onended=()=>{
    dialog.close();
    if(galleryClips.length && ctx?.state==='running' && beatOutput){
      speakVoiceClip(ctx.currentTime+.1,loadVoiceClip('gallery-reminder',12000,galleryVoiceReminder));
    }
  };
  const onFailure=()=>{
    if(dialog.open && dialog.classList.contains('playing-winner-video'))fallback();
  };
  video.onerror=onFailure;
  video.setAttribute('aria-label',$('battleRevealHeading').textContent);
  video.src=clipPath;
  battleRevealTimeout=setTimeout(onFailure,8000);
  video.play().then(()=>clearTimeout(battleRevealTimeout),onFailure);
}
function playChampion(){
  const freestyleResult = freestyle?.done && freestyle.rounds.length ? freestyle : null;
  const result = battle?.done ? battle : freestyleResult;
  if (!result || !ctx || !beatOutput) return;
  const isGroup = Boolean(result.teamSize);
  const totals = freestyleResult ? freestyleScoreSummary(result.rounds, result.players).totals : result.totals;
  const winners = winnerIndices({totals});
  playWinnerCelebration({
    winners, isGroup, hasRecordings: galleryClips.length > 0,
    isCurrent: () => (freestyleResult ? freestyle : battle) === result && result.done,
    onError: () => say('Champion! Replay the celebration to hear the announcement.')
  });
}
function playWinnerCelebration({winners, isGroup = false, hasRecordings, isCurrent, onError}){
  if (!winners.length || !ctx || !beatOutput) return;
  const key = winners.length > 1 ? 'coach-winner-tie' : isGroup ? 'group-winner-prefix' : 'coach-winner-player';
  stop();const celebrationRun=token;
  ctx.resume().then(()=>{
    if (!isCurrent() || token !== celebrationRun) return;
    const start=ctx.currentTime+.08;
    // Original arcade victory flourish, no external music.
    for(const [i,hz] of [523.25,659.25,783.99,1046.50,1318.51].entries()){
      const at=start+i*.12,osc=ctx.createOscillator(),g=ctx.createGain();
      osc.type=i%2?'triangle':'sine';osc.frequency.value=hz;
      g.gain.setValueAtTime(.001,at);g.gain.linearRampToValueAtTime(.19,at+.018);g.gain.exponentialRampToValueAtTime(.001,at+(i===4?.42:.20));
      osc.connect(g);g.connect(beatOutput);osc.start(at);osc.stop(at+(i===4?.44:.22));nodes.push(osc);
    }
    const clip=loadVoiceClip(key,12000,key==='group-winner-prefix'?coachGroupVoiceData[key]:coachChampionVoiceData[key]);
    const announceStart=start+.95;speakVoiceClip(announceStart,clip);
    let reminderStart=announceStart+clip.duration+.38;
    if(winners.length===1){const numberKey=(isGroup?'group':'coach-number-')+(winners[0]+1);const data=isGroup?coachGroupVoiceData:coachChampionNumberData;const number=loadVoiceClip(numberKey,12000,data[numberKey]);const numberStart=announceStart+clip.duration+.19;speakVoiceClip(numberStart,number);reminderStart=numberStart+number.duration+.38;}
    if(hasRecordings){const reminder=loadVoiceClip('gallery-reminder',12000,galleryVoiceReminder);speakVoiceClip(reminderStart,reminder);}
  }).catch(() => { if (isCurrent() && token === celebrationRun) onError(); });
}
function drawBattle(){
  const info=$('battleInfo'),scores=$('battleScores');
  info.hidden=!battle;scores.hidden=!battle;scores.replaceChildren();scores.className='battle-board';info.classList.toggle('champion',!!battle?.done);$('replayChampion').hidden=!battle?.done;
  if(!battle)return;
  if(battle.done){
    const best=Math.max(...battle.totals),winners=winnerIndices(battle).map(i=>competitorLabel(i));
    info.textContent=(winners.length>1?'Tie! ':'Winner! ')+winners.join(' & ')+' · '+best+' / '+(battle.completedRounds*100)+' points · '+battle.completedRounds+' of 10 rounds · Started Level '+battle.startedAt+' · Final completed level '+battleLevelForRound(battle.startedAt,battle.completedRounds);
  }else info.textContent='Round '+battle.round+' of 10 · Level '+battleLevelForRound(battle.startedAt,battle.round)+' · '+competitorLabel(battle.turn)+' of '+battle.players+(battle.teamSize?' · '+battle.teamSize+' dancers':'');
  battle.totals.forEach((score,i)=>{const row=document.createElement('div'),name=document.createElement('span'),points=document.createElement('span');name.textContent=competitorLabel(i);points.textContent=score+' pts';if(battle.done&&winnerIndices(battle).includes(i))row.className='winner';else if(!battle.done&&i===battle.turn)row.className='current';row.append(name,points);scores.append(row);});
}
function updateBattleControls(){
  const active=!!battle&&!battle.done,valid=completedTake&&Number.isFinite(timingResult?.percent);
  $('playerCount').disabled=busy||!!battle||!!takeBlob;
  $('startBattle').disabled=busy||!!battle||!!takeBlob;
  $('battleStyle').disabled=busy||!!battle||!!takeBlob;
  $('battleStartLevel').disabled=busy||!!battle||!!takeBlob;$('battleLevelSettingWrap').hidden=!active;$('battleLevelSetting').disabled=!active||battle.started||busy||startingPlay||cameraPending||!!takeBlob;
  if(active){$('battleLevelSetting').value=String(battle.startedAt);$('battleLevelSettingHint').textContent=battle.started?'Starting level is locked for a fair battle. Each round increases one level, up to 50.':'Choose the shared starting level before anyone records.';}
  $('endBattle').hidden=!battle;$('endBattle').disabled=busy||startingPlay||cameraPending;
  $('acceptBattle').hidden=!active;$('acceptBattle').disabled=!active||busy||startingPlay||cameraPending||!takeBlob||!valid;
  $('acceptBattle').textContent=active&&battle.round===10&&battle.turn===battle.players-1?'Reveal champion':active&&battle.teamSize?'Next group':'Next player';
  const finalTurn=active&&battle.turn===battle.players-1&&!!takeBlob&&valid;
  $('finishBattle').hidden=!active;$('finishBattle').disabled=!active||busy||startingPlay||cameraPending||(!battle.completedRounds&&!finalTurn);
  $('finishBattle').textContent=active&&!battle.completedRounds&&!finalTurn?'Finish one full round to reveal a winner':'Finish early & reveal winner';
  if(battle){
    for(const id of ['level','palette','tempo','lead','next','motionOpt','advanceLevel','nextRound'])$(id).disabled=true;
    $('advanceLevel').hidden=true;$('nextRound').hidden=true;
    if(active&&valid){$('redoTake').disabled=true;$('discardTake').disabled=true;}
    if(battle.done){$('play').disabled=true;$('play').textContent='Battle complete';}
  }else{$('advanceLevel').hidden=!takeBlob||!completedTake||soloFinished;$('nextRound').hidden=true;}
  drawBattle();
}
function setBattleRoundLevel(){const level=battleLevelForRound(battle.startedAt,battle.round);$('level').value=String(level);$('tempo').value=String(90+Math.max(0,level-10));$('bpm').value=$('tempo').value;generate(battle.usedTimings);}
$('battleLevelSetting').onchange=()=>{if(!battle||battle.done||battle.started||busy||startingPlay||cameraPending||takeBlob)return;const value=chosenSoloStart($('battleLevelSetting').value);battle.startedAt=value;$('battleStartLevel').value=String(value);battle.usedTimings.clear();stop();setBattleRoundLevel();syncUI();say('Battle starts at Level '+value+'. Everyone gets fresh timing at the same difficulty.');};
function startBattle(){
  const {players,teamSize}=battleSetup($('playerCount').value);
  if(busy||battle||takeBlob||!Number.isInteger(players)||players<1||players>6)return;
  if(players===1){soloStartedAt=chosenSoloStart($('soloStartLevel').value);soloCompleted=0;soloAttempted=0;soloFinished=false;clearGallery();$('motionOpt').checked=true;stop();setSoloLevel(soloStartedAt);$('achievementEligibility').value='';$('shareAchievement').disabled=true;say('Starting at Level '+soloStartedAt+'. Score 85% or higher to advance. Press Play & Record when ready.');return;}
  clearGallery();stop();battle={players,teamSize,startedAt:chosenSoloStart($('battleStartLevel').value),started:false,round:1,turn:0,totals:Array(players).fill(0),completedTotals:Array(players).fill(0),completedRounds:0,done:false,usedTimings:new Set(),previousLevel:$('level').value,previousStyle:$('palette').value,previousTempo:$('tempo').value};
  $('palette').value=$('battleStyle').value;$('motionOpt').checked=true;setBattleRoundLevel();syncUI();renderGallery();
  say(competitorLabel(0)+', press Play & Record! '+(teamSize?'Fit your whole group in the camera. Dance together.':'Every player gets a fresh eight-count at the same difficulty.'));
}
function rememberCompletedRound(){battle.completedRounds=battle.round;battle.completedTotals=battle.totals.slice();}
function showBattleChampion(){
  battle.done=true;releaseCamera();syncUI();renderGallery();
  say('Dance battle complete! Scroll below to save your videos. Unsaved videos disappear when you leave or reload the game.');$('gamePanel').scrollIntoView({block:'start'});showBattleReveal();
}
function acceptBattleScore(){
  if(!battle||battle.done||busy||startingPlay||cameraPending||!completedTake||!takeBlob||!Number.isFinite(timingResult?.percent))return;
  archiveBattleTake();battle.totals[battle.turn]+=timingResult.percent;
  clearTake();stop();
  if(battle.turn+1<battle.players){battle.turn++;generate(battle.usedTimings);}
  else{
    rememberCompletedRound();
    if(battle.round===10){showBattleChampion();return;}
    battle.round++;battle.turn=0;battle.usedTimings.clear();setBattleRoundLevel();
  }
  syncUI();
  say('Pass the phone to '+competitorLabel(battle.turn)+'. Your fresh beat is ready. Press Play & Record when ready.');focusPlay();
}
function finishBattleEarly(){
  if(!battle||battle.done||busy||startingPlay||cameraPending)return;
  const completesRound=battle.turn===battle.players-1&&!!takeBlob&&completedTake&&Number.isFinite(timingResult?.percent);
  if(!battle.completedRounds&&!completesRound)return;
  const hasPartial=!completesRound&&(battle.turn>0||!!takeBlob);
  if(hasPartial&&!window.confirm('Finish the game now? This unfinished round will not count. The winner will be chosen using '+battle.completedRounds+' complete round(s).'))return;
  archiveBattleTake();
  if(completesRound){battle.totals[battle.turn]+=timingResult.percent;rememberCompletedRound();}
  else battle.totals=battle.completedTotals.slice();
  stop();showBattleChampion();
}
function endBattle(){
  if(busy||startingPlay||cameraPending||!battle)return;
  if((galleryClips.length||takeBlob)&&!window.confirm('Leave this game? Unsaved videos will disappear permanently. Save any clips you want to keep first.'))return;
  if(!battle.done&&!galleryClips.length&&!takeBlob&&!window.confirm('End this game and clear the scores?'))return;
  const prev=battle.previousLevel,previousStyle=battle.previousStyle,previousTempo=battle.previousTempo;battle=null;clearGallery();clearTake();releaseCamera();stop();$('level').value=prev;$('palette').value=previousStyle;$('tempo').value=previousTempo;$('bpm').value=previousTempo;generate();syncUI();say('Game ended. Choose solo or start a new battle.');
}
$('finishBattle').onclick=finishBattleEarly;$('replayChampion').onclick=showBattleReveal;$('startBattle').onclick=startBattle;$('acceptBattle').onclick=acceptBattleScore;$('endBattle').onclick=endBattle;
const priorLevelChange=$('level').onchange;$('level').onchange=()=>{priorLevelChange();if(takeBlob)clearTake();try{localStorage.setItem('beat-iq-game-level',$('level').value)}catch{}syncUI();};
$('saveTake').onclick=saveVideo;$('shareTake').onclick=shareVideo;
$('copyCaption').onclick=async()=>{try{await navigator.clipboard.writeText(challengeCaption);say('Caption copied. Paste it when sharing on an eligible account.');}catch(e){say(challengeCaption);}};
window.addEventListener('beforeunload',e=>{if(galleryClips.length||takeBlob){e.preventDefault();e.returnValue='';}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)return;if(busy&&mediaRecorder?.state==='recording'){completedTake=false;takeScoreEmbedded=false;finishRecording('Recording paused because the game was no longer visible. Keep the game open and try again.');}else if(!busy&&readyCamera()){releaseCamera();syncUI();}});
window.addEventListener('pagehide', () => {
  hiddenPage = true;
  playSequence++;
  if (busy) finishRecording('Recording ended when you left the page.');
  recordSequence++;
  releaseCamera();
  // Safari can restore this page after handing off a download. Keep its session recordings.
  stopTiming();
  stopBranding();
});
window.addEventListener('pageshow', () => {
  hiddenPage = false;
  syncUI();
  if (galleryReady()) renderGallery();
});

// Game entry flow: no camera or narration starts automatically at launch.
let freePlayOnly=false;
let appScreen='landing',guideSpeech=[],guideTrigger=null,guideGeneration=0;
const guideSegments=[
 'Ready to smash the beats? Press Play and Record, and allow camera access if asked.',
 'The camera records your reaction while you listen to one eight count.',
 'Choose Coach voice or Four beats only for the countdown. After the count-in, the same beat repeats. Match every sound.',
 'The camera stops when the challenge is complete.',
 'Choose your starting level before beginning solo mode. Check your estimated timing score. Score eighty-five percent or higher to unlock the next solo level. If you score lower, keep practicing at the same level. Finish whenever you like to see your achievement, or go all the way to level fifty.',
 'In multiplayer, choose a shared starting level before anyone records. Every player or team gets different beats at the same difficulty. Each round moves up one level, up to fifty. In teams, dance together for one group timing score. The highest total after ten rounds wins.',
 'When your game is finished, scroll down to save your favorite videos before you leave. Have fun! Let’s smash those beats!'
];
function showAppScreen(screen){
  appScreen=screen;document.body.classList.toggle('game-active',screen==='game');
  for(const id of ['landing','welcome','studio','membership','mode','game']) $(id+'Screen').hidden=id!==screen;
  if(screen==='mode'){$('multiSetup').hidden=true;$('chooseMulti').setAttribute('aria-expanded','false');$('soloSetup').hidden=true;$('chooseSolo').setAttribute('aria-expanded','false');}
  if(screen==='mode'){
    closeFreestyleSetup();
    $('chooseSight').hidden=freePlayOnly;
    $('chooseFreestyle').hidden=freePlayOnly;
    $('modeTitle').textContent=freePlayOnly?'Free Play':'Choose your game';
    $('backWelcome').textContent=freePlayOnly?'‹ Home':'Back to welcome';
  }
  if(screen==='game')$('gameModeLabel').textContent=freestyle?'Freestyle to My Song':battle?(battle.teamSize?Array(battle.players).fill(battle.teamSize).join(' vs ')+' · Group battle':'Multiplayer · '+battle.players+' players'):'Solo';
  const heading=$(({landing:'landingTitle',welcome:'welcomeTitle',studio:'studioTitle',membership:'membershipTitle',mode:'modeTitle',game:'changeMode'})[screen]);
  heading.focus({preventScroll:true});window.scrollTo(0,0);
}
function returnToModes(){
  if(busy||cameraPending||startingPlay)return;
  if(battle){endBattle();if(battle)return;}
  else{
    if((galleryClips.length||takeBlob)&&!window.confirm('Leave this game? Unsaved videos will disappear permanently. Save any you want to keep after finishing the game.'))return;
    if (freestyle) {
      freestyle = null;
      $('freestyleFile').value = '';
      $('challengeTitle').textContent = 'Play the beat';
    }
    soloFinished=false;soloAttempted=0;soloCompleted=0;soloStartedAt=1;clearGallery();clearTake();releaseCamera();stop();syncUI();
  }
  showAppScreen('mode');
}
function stopGuideVoice(){
  // Invalidate callbacks before cancelling queued speech.
  guideGeneration++;
  guideSpeech=[];
  if('speechSynthesis' in window)window.speechSynthesis.cancel();
  $('stopGuide').disabled=true;$('replayGuide').disabled=false;
}
function speakGuide(){
  stopGuideVoice();
  if(!('speechSynthesis' in window)||!('SpeechSynthesisUtterance' in window)){
    $('guideStatus').textContent='Voice playback is not supported on this device. Read the steps above.';return;
  }
  try{
    const run=guideGeneration;
    const synth=window.speechSynthesis;
    let count=0;
    // Queue short phrases during the user's tap instead of one long utterance.
    // Keep all utterances alive until the final closing line has ended.
    guideSpeech=guideSegments.map((words,index)=>{
      const u=new SpeechSynthesisUtterance(words);u.lang='en-US';u.rate=.94;u.pitch=1.05;
      u.onstart=()=>{if(run===guideGeneration)$('guideStatus').textContent='Playing instructions · '+(index+1)+' of '+guideSegments.length+'…';};
      u.onend=()=>{
        if(run!==guideGeneration)return;
        count++;
        if(count===guideSegments.length){
          guideSpeech=[];$('stopGuide').disabled=true;$('replayGuide').disabled=false;
          $('guideStatus').textContent='Ready to play. Have fun!';
        }
      };
      u.onerror=()=>{
        if(run!==guideGeneration)return;
        stopGuideVoice();$('guideStatus').textContent='Voice playback was interrupted. Press Play voice to try again, or read the steps above.';
      };
      return u;
    });
    $('stopGuide').disabled=false;$('replayGuide').disabled=true;$('guideStatus').textContent='Playing instructions…';
    if(synth.paused)synth.resume();
    for(const u of guideSpeech)synth.speak(u);
  }catch(e){stopGuideVoice();$('guideStatus').textContent='Voice unavailable. Read the steps above.';}
}
function openGuide(event){
  if(busy||cameraPending||startingPlay)return;
  if(appScreen==='game')stop();
  guideTrigger=event.currentTarget;
  const dialog=$('playGuide');
  if(typeof dialog.showModal==='function'){if(!dialog.open)dialog.showModal();}
  else dialog.setAttribute('open','');
  speakGuide();
}
function closeGuide(){
  stopGuideVoice();$('guideStatus').textContent='';
  const dialog=$('playGuide');
  if(typeof dialog.close==='function'){if(dialog.open)dialog.close();}
  else dialog.removeAttribute('open');
  if(guideTrigger)guideTrigger.focus();
}
function closeFreestyleSetup() {
  $('freestyleSetup').hidden = true;
  $('chooseFreestyle').setAttribute('aria-expanded', 'false');
}
$('chooseFreestyle').onclick = event => {
  const form = $('freestyleSetup');
  if (betaPremiumModesLocked) {
    showPremiumModeNotice('Freestyle to My Song', event.currentTarget);
    return;
  }
  if (!form.hidden) {
    closeFreestyleSetup();
    return;
  }
  for (const [setup, button] of [['soloSetup', 'chooseSolo'], ['multiSetup', 'chooseMulti']]) {
    $(setup).hidden = true;
    $(button).setAttribute('aria-expanded', 'false');
  }
  form.hidden = false;
  $('chooseFreestyle').setAttribute('aria-expanded', 'true');
  $('freestyleFile').focus();
};
$('freestyleSetup').onsubmit = startFreestyle;
$('openFreePlay').onclick=()=>{
  freePlayOnly=true;
  showAppScreen('mode');
};
$('openMembers').onclick=()=>{
  freePlayOnly=false;
  showAppScreen('welcome');
};
$('openStudio').onclick=()=>showAppScreen('studio');
$('playerBack').onclick=()=>showAppScreen('landing');
$('studioBack').onclick=()=>showAppScreen('landing');
const landingTheme=$('landingTheme');
const settingsTheme=$('theme');
landingTheme.value=settingsTheme.value;
landingTheme.addEventListener('change',()=>{
  settingsTheme.value=landingTheme.value;
  settingsTheme.dispatchEvent(new Event('change'));
});
settingsTheme.addEventListener('change',()=>{landingTheme.value=settingsTheme.value;});
$('enterGame').onclick=()=>showAppScreen('mode');
$('backWelcome').onclick=()=>showAppScreen(freePlayOnly?'landing':'welcome');
$('chooseSolo').onclick=()=>{closeFreestyleSetup();const opened=$('soloSetup').hidden;$('soloSetup').hidden=!opened;$('chooseSolo').setAttribute('aria-expanded',String(opened));$('multiSetup').hidden=true;$('chooseMulti').setAttribute('aria-expanded','false');if(opened)$('soloStartLevel').focus();};
$('startSolo').onclick=()=>{$('playerCount').value='1';startBattle();showAppScreen('game');};
$('chooseMulti').onclick=()=>{closeFreestyleSetup();$('soloSetup').hidden=true;$('chooseSolo').setAttribute('aria-expanded','false');const opened=!$('multiSetup').hidden;$('multiSetup').hidden=opened;$('chooseMulti').setAttribute('aria-expanded',String(!opened));if(!opened){if(battleSetup($('playerCount').value).players<2)$('playerCount').value='2';$('teamHelp').hidden=!battleSetup($('playerCount').value).teamSize;$('battleStyle').value=$('palette').value;$('playerCount').focus();}};
$('playerCount').onchange=()=>{$('teamHelp').hidden=!battleSetup($('playerCount').value).teamSize;};
$('startBattle').onclick=()=>{if(battleSetup($('playerCount').value).players<2)return;startBattle();if(battle)showAppScreen('game');};
$('changeMode').onclick=returnToModes;$('endBattle').onclick=returnToModes;
for(const button of document.querySelectorAll('.guide-open'))button.onclick=openGuide;
$('replayGuide').onclick=speakGuide;
$('stopGuide').onclick=()=>{stopGuideVoice();$('guideStatus').textContent='Voice stopped.';};
$('closeGuide').onclick=closeGuide;$('doneGuide').onclick=closeGuide;
$('playGuide').addEventListener('cancel',e=>{e.preventDefault();closeGuide();});
$('playGuide').addEventListener('close',()=>{stopGuideVoice();$('guideStatus').textContent='';});
window.addEventListener('pagehide',stopGuideVoice);

syncUI();
