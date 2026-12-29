// ログインなしで、同じ招待リンクを開いた人どうしを直接つなぐ。
// 相手探しだけ公開の中継サーバーを使い、描いた線はスマホどうしで直接（暗号化して）やり取りする。
import {joinRoom} from './vendor/trystero.js';

// 合言葉はリンクの # の後ろに入る。# より後ろはサーバーに送られない
function code(){
  const have=/^#([a-z0-9]{16})$/.exec(location.hash)?.[1];
  if(have)return have;
  const abc='abcdefghijkmnpqrstuvwxyz23456789';
  const made=[...crypto.getRandomValues(new Uint8Array(16))].map(n=>abc[n%32]).join('');
  history.replaceState(null,'','#'+made);
  return made;
}

export async function connect(onTrouble){
  const secret=code();
  addEventListener('hashchange',()=>location.reload());
  const net=joinRoom({appId:'yamaguchihusjjp-a11y.github.io/hikari',password:secret,identity:'none',relayConfig:{warnOnRelayFailure:false}},secret);
  const me=(await net.getSelf()).peerId;
  const wire=net.makeAction('state');
  const all=new Map([[me,{}]]);
  const view=(peer,presence)=>({peer,presence,kind:'viewer',sameTab:peer===me});
  const peers=()=>[...all].map(([id,p])=>view(id,p));
  let tell=()=>{},timer=0,playing=null,beat=Date.now();
  const heard=new Map();

  // 曲の音は会話向けの低い音質になりがちなので、上限を上げる
  const tune=()=>setTimeout(()=>{for(const{connection}of Object.values(net.getPeers()))for(const s of connection?.getSenders()||[]){
    if(s.track?.kind!=='audio')continue;const p=s.getParameters();if(p.encodings?.[0]){p.encodings[0].maxBitrate=128000;s.setParameters(p).catch(()=>{})}}},1500);
  const add=(stream,opt)=>Promise.resolve(net.addStream(stream,opt)).then(tune).catch(()=>{});

  net.onPeerJoin(({peerId})=>{
    all.set(peerId,{});heard.set(peerId,Date.now());onTrouble('');
    wire.send(all.get(me),{target:peerId}).catch(()=>{});
    if(playing)add(playing,{target:peerId});
    tell({peers:peers(),joined:[view(peerId,{})],updated:[],left:[]});
  });
  const gone=peerId=>{
    heard.delete(peerId);const p=all.get(peerId);if(!p)return;all.delete(peerId);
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
    const back=!all.has(peerId);all.set(peerId,data);heard.set(peerId,Date.now());
    tell({peers:peers(),joined:back?[view(peerId,data)]:[],updated:back?[]:[view(peerId,data)],left:[]});
  });
  net.onError(e=>{if(e.code==='peer-connect-failed'&&all.size<2)onTrouble('つながりにくいようです。Wi-Fiで試してください')});

  return{
    link:()=>location.href,
    cast(stream){for(const t of stream.getAudioTracks())t.contentHint='music';playing=stream;add(stream)},
    hush(stream){if(playing===stream)playing=null;try{Promise.resolve(net.removeStream(stream)).catch(()=>{})}catch{}},
    onSound(f){net.onPeerStream((stream,{peerId})=>f(stream,peerId))},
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
