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
  let tell=()=>{},timer=0;

  net.onPeerJoin(({peerId})=>{
    all.set(peerId,{});onTrouble('');
    wire.send(all.get(me),{target:peerId}).catch(()=>{});
    tell({peers:peers(),joined:[view(peerId,{})],updated:[],left:[]});
  });
  net.onPeerLeave(({peerId})=>{
    const p=all.get(peerId);if(!p)return;all.delete(peerId);
    tell({peers:peers(),joined:[],updated:[],left:[view(peerId,p)]});
  });
  wire.onMessage((data,{peerId})=>{
    if(!data||typeof data!=='object'||Array.isArray(data)||!all.has(peerId))return;
    all.set(peerId,data);
    tell({peers:peers(),joined:[],updated:[view(peerId,data)],left:[]});
  });
  net.onError(e=>{if(e.code==='peer-connect-failed'&&all.size<2)onTrouble('つながりにくいようです。Wi-Fiで試してください')});

  return{
    link:()=>location.href,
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
