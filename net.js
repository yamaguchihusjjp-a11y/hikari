// ログインなしで、同じ招待リンクを開いた人どうしを直接つなぐ。
// 相手探しだけ公開の中継サーバーを使い、描いた線はスマホどうしで直接（暗号化して）やり取りする。
import {joinRoom} from './vendor/trystero.js';

// 合言葉はリンクの # の後ろに入る。# より後ろはサーバーに送られない
function code(){
  const have=/^#([a-z0-9]{16})$/.exec(location.hash)?.[1];
  if(have)return have;
  const abc='abcdefghijkmnpqrstuvwxyz23456789';
  const made=[...crypto.getRandomValues(new Uint8Array(16))].map(n=>abc[n%32]).join('');
  history.replaceState(null,'',location.pathname+location.search+'#'+made);
  return made;
}

export async function connect(onTrouble){
  const secret=code();
  addEventListener('hashchange',()=>location.reload());
  const net=joinRoom({appId:'yamaguchihusjjp-a11y.github.io/hikari',password:secret,identity:'none',relayConfig:{warnOnRelayFailure:false}},secret);
  const me=(await net.getSelf()).peerId;
  const wire=net.makeAction('state'),chat=net.makeAction('chat');
  // 声は、通話に入っている人にだけ送る
  // 2人が同時に送り始めると接続のやり直しがぶつかり、片方が無音になる。
  // 番号の小さい人が先に送り、大きい人は相手の声が届いてから（来なければ2.5秒後に）送る
  let voice=null;const told=new Set(),turn=new Map();
  const myTurn=id=>{if(me<id||turn.get(id)==='go')return true;
    if(!turn.has(id)){turn.set(id,'wait');setTimeout(()=>{if(turn.get(id)==='wait'){turn.set(id,'go');speakTo()}},2500)}return false};
  const speakTo=()=>{if(!voice)return;for(const[id,p]of all){if(id===me)continue;
    if(p.voice!==true)turn.delete(id);
    if(p.voice===true&&!told.has(id)&&myTurn(id)){told.add(id);Promise.resolve(net.addStream(voice,{target:id,metadata:{type:'voice'}})).catch(()=>told.delete(id))}
    else if(p.voice!==true&&told.delete(id))try{net.removeStream(voice,{target:id})}catch{}}};
  const all=new Map([[me,{}]]);
  const view=(peer,presence)=>({peer,presence,kind:'viewer',sameTab:peer===me});
  const peers=()=>[...all].map(([id,p])=>view(id,p));
  // 「声が届かない」と言われたら、その人にだけ送り直す
  const again=net.makeAction('again');
  again.onMessage((kind,{peerId})=>{
    if(kind==='music'&&playing){
      const stream=playing;try{net.removeStream(stream,{target:peerId})}catch{}
      setTimeout(()=>{if(playing===stream&&all.has(peerId))add(stream,{target:peerId,metadata:{type:'music'}})},400+Math.random()*600);return}
    if(kind!=='voice'||!voice||!told.has(peerId))return;
    try{net.removeStream(voice,{target:peerId})}catch{}
    told.delete(peerId);setTimeout(speakTo,400+Math.random()*600);
  });
  let tell=()=>{},timer=0,playing=null,beat=Date.now();
  const heard=new Map();

  // 曲の音は会話向けの低い音質になりがちなので、上限を上げる
  const tune=()=>setTimeout(()=>{for(const{connection}of Object.values(net.getPeers()))for(const s of connection?.getSenders()||[]){
    if(s.track?.contentHint!=='music')continue;const p=s.getParameters();if(p.encodings?.[0]){p.encodings[0].maxBitrate=128000;s.setParameters(p).catch(()=>{})}}},1500);
  const add=(stream,opt)=>Promise.resolve(net.addStream(stream,opt)).then(tune).catch(()=>{});

  net.onPeerJoin(({peerId})=>{
    all.set(peerId,{});heard.set(peerId,Date.now());onTrouble('');
    wire.send(all.get(me),{target:peerId}).catch(()=>{});
    if(playing)add(playing,{target:peerId,metadata:{type:'music'}});
    tell({peers:peers(),joined:[view(peerId,{})],updated:[],left:[]});
  });
  const gone=peerId=>{
    heard.delete(peerId);const p=all.get(peerId);if(!p)return;all.delete(peerId);told.delete(peerId);turn.delete(peerId);
    tell({peers:peers(),joined:[],updated:[],left:[view(peerId,p)]});
  };
  net.onPeerLeave(({peerId})=>gone(peerId));
  // 3秒ごとに「いるよ」と送り合い、10秒届かない人は人数から外す（戻ってきたらまた加える）
  setInterval(()=>{
    wire.send(all.get(me)).catch(()=>{});
    const now=Date.now();if(now-beat>6000)for(const id of heard.keys())heard.set(id,now);   // 自分が止まっていた時は相手を外さない
    beat=now;for(const[id,t]of heard)if(now-t>10000)gone(id);
  },3000);
  addEventListener('pagehide',()=>net.leave());
  addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
  wire.onMessage((data,{peerId})=>{
    if(!data||typeof data!=='object'||Array.isArray(data)||peerId===me)return;
    const back=!all.has(peerId);all.set(peerId,data);heard.set(peerId,Date.now());speakTo();
    tell({peers:peers(),joined:back?[view(peerId,data)]:[],updated:back?[]:[view(peerId,data)],left:[]});
  });
  net.onError(e=>{if(e.code==='peer-connect-failed'&&all.size<2)onTrouble('つながりにくいようです。Wi-Fiで試してください')});

  return{
    link:()=>location.origin+location.pathname+location.hash,
    cast(stream){for(const t of stream.getAudioTracks())t.contentHint='music';playing=stream;add(stream,{metadata:{type:'music'}})},
    hush(stream){if(playing===stream)playing=null;try{Promise.resolve(net.removeStream(stream)).catch(()=>{})}catch{}},
    onSound(f){net.onPeerStream((stream,{peerId,metadata})=>{
      if(metadata?.type==='voice'&&turn.get(peerId)!=='go')setTimeout(()=>{turn.set(peerId,'go');speakTo()},500);
      f(stream,peerId,metadata?.type)})},
    ask(id,kind){again.send(kind,{target:id}).catch(()=>{})},
    say(t){chat.send(t).catch(()=>{})},
    onSay(f){chat.onMessage((t,{peerId})=>f(t,peerId))},
    speak(stream){if(voice)for(const id of told)try{net.removeStream(voice,{target:id})}catch{}
      told.clear();turn.clear();voice=stream;speakTo()},
    peers,connected:()=>true,
    onConnection(f){queueMicrotask(()=>f(true))},
    onPeers(f){tell=f;queueMicrotask(()=>f({peers:peers(),joined:peers(),updated:[],left:[]}))},
    async presence(patch){
      const next={...all.get(me),...patch};
      for(const k in next)if(next[k]===null)delete next[k];
      all.set(me,next);
      // 1秒に約30回までにまとめて送る
      timer||=setTimeout(()=>{timer=0;if(all.size>1)wire.send(all.get(me)).catch(()=>{})},33);
    }
  };
}
