"use client";

import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { LiveKitRoom, VideoConference } from "@livekit/components-react";
import "@livekit/components-styles";

type LiveRoomProps = { roomName: string; isHost: boolean; isGuest?: boolean; liveSessionId: string; creatorId: string; onLeave: () => void };
const LIVE_GIFTS = [
  {code:"heart",name:"Heart",emoji:"🥰",coins:5},{code:"rose",name:"Rose",emoji:"🌹",coins:1},
  {code:"star",name:"Star",emoji:"⭐",coins:50},{code:"diamond",name:"Diamond",emoji:"💎",coins:100},
  {code:"heart_me",name:"Heart Me",emoji:"❤️",coins:1},
  {code:"finger_heart",name:"Finger Heart",emoji:"🫰",coins:5},{code:"ice_cream",name:"Ice Cream Cone",emoji:"🍦",coins:1},
  {code:"cake_slice",name:"Cake Slice",emoji:"🍰",coins:10},{code:"bike",name:"Bike",emoji:"🚲",coins:20},{code:"lion",name:"Lion",emoji:"🦁",coins:4888},
  {code:"castle",name:"Castle",emoji:"🏰",coins:10000},{code:"sports_car",name:"Sports Car",emoji:"🏎️",coins:50000},
  {code:"airplane",name:"Airplane",emoji:"✈️",coins:100000}
];

type FlyingGift = { id:string; code:string; sender:string; emoji:string; name:string };
export default function LiveRoom({ roomName, isHost, isGuest = false, liveSessionId, creatorId, onLeave }: LiveRoomProps) {
  const [giftTrayOpen,setGiftTrayOpen]=useState(false);
  const [selectedGift,setSelectedGift]=useState("heart");
  const [giftBusy,setGiftBusy]=useState(false);
  const [giftNotice,setGiftNotice]=useState("");
  const [coinBalance,setCoinBalance]=useState(0);
  const [flyingGift,setFlyingGift]=useState<FlyingGift|null>(null);
  const [credentials, setCredentials] = useState<{ token: string; serverUrl: string } | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [retryCount, setRetryCount] = useState(0);
  const [toolsOpen,setToolsOpen]=useState(false);
  const [inviteOpen,setInviteOpen]=useState(false);
  const [hostProfile,setHostProfile]=useState<any>(null);
  const [inviteProfiles,setInviteProfiles]=useState<any[]>([]);
  const [roomNotice,setRoomNotice]=useState("");

  useEffect(()=>{
    if(!supabase)return;
    let alive=true;
    supabase.from("profiles").select("id,username,display_name,avatar_url").eq("id",creatorId).maybeSingle().then(({data})=>{if(alive)setHostProfile(data);});
    return()=>{alive=false;};
  },[creatorId]);
  useEffect(()=>{
    if(!inviteOpen||!supabase)return;
    let alive=true;
    supabase.from("profiles").select("id,username,display_name,avatar_url").neq("id",creatorId).order("username").limit(30).then(({data})=>{if(alive)setInviteProfiles(data??[]);});
    return()=>{alive=false;};
  },[inviteOpen,creatorId]);
  useEffect(()=>{
    const client = supabase;
    if(!client)return;
    let alive=true;
    client.auth.getUser().then(({data})=>{
      if(data.user)client.from("creator_wallets").select("coin_balance").eq("user_id",data.user.id).maybeSingle()
        .then(({data:wallet})=>{if(alive)setCoinBalance(wallet?.coin_balance??0);});
    });
    return()=>{alive=false;};
  },[]);

  useEffect(()=>{
    if(!supabase || !liveSessionId)return;
    let alive=true;
    const showGift=async(row:any)=>{
      const gift=LIVE_GIFTS.find(item=>item.code===row.gift_code);
      if(!gift)return;
      const {data:profile}=await supabase!.from("profiles").select("username,display_name").eq("id",row.sender_id).maybeSingle();
      if(!alive)return;
      const id=String(row.id);
      setFlyingGift({id,code:gift.code,sender:profile?.username||profile?.display_name||"A viewer",emoji:gift.emoji,name:gift.name});
      window.setTimeout(()=>setFlyingGift(current=>current?.id===id?null:current),3600);
    };
    const channel=supabase.channel("vilabulb-live-gifts-"+liveSessionId)
      .on("postgres_changes",{event:"INSERT",schema:"public",table:"live_gifts",filter:"live_session_id=eq."+liveSessionId},payload=>{void showGift(payload.new);})
      .subscribe();
    return()=>{alive=false;void supabase!.removeChannel(channel);};
  },[liveSessionId]);

  const sendLiveGift=async()=>{
    if(!supabase)return;
    setGiftBusy(true);setGiftNotice("");
    const {data,error}=await supabase.rpc("send_live_gift",{p_creator_id:creatorId,p_live_session_id:liveSessionId,p_gift_code:selectedGift});
    if(error)setGiftNotice(error.message);
    else{
      const cost=data?.coin_cost??LIVE_GIFTS.find(g=>g.code===selectedGift)?.coins??0;
      setCoinBalance(value=>Math.max(0,value-cost));
      setGiftNotice("Gift sent! Everyone in this LIVE can see it.");
    }
    setGiftBusy(false);
  };

  useEffect(() => {
    let active = true;
    setLoading(true); setError(""); setCredentials(null);
    const connect = async () => {
      try {
        const { data } = await (await import("../lib/supabase")).supabase!.auth.getSession();
        const sessionToken = data.session?.access_token;
        if (!sessionToken) throw new Error("Please log in again to join this live room.");
        const response = await fetch("/api/livekit/token", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionToken}` },
          body: JSON.stringify({ roomName, role: isHost ? "host" : isGuest ? "guest" : "viewer" })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Unable to join this live room.");
        if (active) setCredentials({ token: result.token, serverUrl: result.serverUrl });
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Live connection failed.");
      } finally { if (active) setLoading(false); }
    };
    connect();
    return () => { active = false; };
  }, [roomName, isHost, isGuest, retryCount]);

  return (
    <div className="live-room-overlay live-room-tiktok">
      <div className="live-room-header live-room-topbar">
        <div className="live-room-host"><span className="live-room-host-avatar">{hostProfile?.avatar_url?<img src={hostProfile.avatar_url} alt=""/>:(hostProfile?.username||"V").slice(0,1).toUpperCase()}</span><span className="live-room-host-copy"><strong>@{hostProfile?.username||hostProfile?.display_name||"VILABULB creator"}</strong><small>{isHost?"You are LIVE":isGuest?"Co-hosting LIVE":"Live now"}</small></span><span className="live-badge">● LIVE</span></div>
        <div className="live-room-top-actions"><button type="button" onClick={()=>setToolsOpen(v=>!v)}>•••</button><button type="button" onClick={onLeave}>×</button></div>
      </div>
      {loading&&<div className="live-room-message">Connecting to VILABULB LIVE…</div>}
      {error&&<div className="live-room-message live-room-error">{error}<button type="button" onClick={()=>setRetryCount(v=>v+1)}>Reconnect</button></div>}
      {credentials&&!error&&<LiveKitRoom token={credentials.token} serverUrl={credentials.serverUrl} connect={true} video={isHost||isGuest} audio={isHost||isGuest} onError={err=>setError(err.message||"Live connection failed.")} onDisconnected={()=>setError("Your live connection was interrupted. Check your internet connection and tap Reconnect.")} data-lk-theme="default" className="livekit-stage livekit-stage-tiktok"><VideoConference/></LiveKitRoom>}
      <div className="live-room-bottom-overlay"><div className="live-room-stream-label"><strong>{isHost?"Your LIVE":"Welcome to this LIVE"}</strong><span>Join the conversation and support the creator</span></div>
        {flyingGift&&<div key={flyingGift.id} className="live-gift-animation" aria-live="polite"><span>{flyingGift.emoji}</span><strong>{flyingGift.sender} sent {flyingGift.name}!</strong></div>}
        <div className="live-room-action-dock"><button onClick={()=>setInviteOpen(true)}><span>👥</span><small>Guests</small></button><button onClick={()=>setToolsOpen(v=>!v)}><span>✨</span><small>Effects</small></button><button onClick={()=>setGiftTrayOpen(true)}><span>🎁</span><small>Gifts</small></button><button onClick={()=>{if(navigator.share)void navigator.share({title:"VILABULB LIVE",text:"Watch this LIVE on VILABULB"}).catch(()=>{});}}><span>↗</span><small>Share</small></button><button className="live-room-end-action" onClick={onLeave}><span>×</span><small>{isHost?"End":"Leave"}</small></button></div>
      </div>
      {toolsOpen&&<div className="live-room-tools-panel"><header><strong>LIVE settings</strong><button onClick={()=>setToolsOpen(false)}>×</button></header><button onClick={()=>setRoomNotice("Camera and microphone are controlled by browser permissions.")}>Camera & microphone</button><button onClick={()=>setRoomNotice("LIVE effects are coming soon.")}>LIVE effects</button><button onClick={()=>setRoomNotice("Keep your LIVE respectful and safe for everyone.")}>Community guidelines</button></div>}
      {inviteOpen&&<div className="live-room-invite-backdrop" onClick={()=>setInviteOpen(false)}><section className="live-room-invite-panel" onClick={e=>e.stopPropagation()}><header><div><strong>Go LIVE with guests</strong><small>Invite creators to join your stream</small></div><button onClick={()=>setInviteOpen(false)}>×</button></header><p>Host + up to 3 guests can appear together. Guest invitation delivery still needs to be connected.</p><div className="live-room-invite-list">{inviteProfiles.map(profile=><div className="live-room-invite-person" key={profile.id}><span>{profile.avatar_url?<img src={profile.avatar_url} alt=""/>:(profile.username||"V").slice(0,1).toUpperCase()}</span><b>@{profile.username||profile.display_name||"creator"}</b><button onClick={()=>setRoomNotice("Guest invitation delivery is not enabled yet.")}>Invite</button></div>)}</div></section></div>}
      {roomNotice&&<div className="live-room-notice" role="status">{roomNotice}<button onClick={()=>setRoomNotice("")}>×</button></div>}
      {!isHost&&<button type="button" className="live-gift-fab" onClick={()=>setGiftTrayOpen(v=>!v)}>🎁 <span>Gifts</span></button>}
      {giftTrayOpen&&<div className="live-gift-drawer"><div className="live-gift-reward"><span className="live-gift-avatar">V</span><div><strong>Send a Gift to support this LIVE</strong><small>Choose a gift to make the stream come alive</small></div><button onClick={()=>setGiftTrayOpen(false)}>×</button></div><div className="live-gift-heading"><strong>LIVE Gifts</strong><span>Balance: {coinBalance.toLocaleString()} 🪙</span></div><div className="live-gift-grid">{LIVE_GIFTS.map(gift=><button key={gift.code} className={selectedGift===gift.code?"live-gift-item selected":"live-gift-item"} onClick={()=>setSelectedGift(gift.code)}><span className="live-gift-emoji">{gift.emoji}</span><b>{gift.name}</b><small>🪙 {gift.coins.toLocaleString()}</small></button>)}</div><div className="live-gift-footer"><span>Selected: <b>{LIVE_GIFTS.find(g=>g.code===selectedGift)?.name}</b></span><button disabled={giftBusy} onClick={sendLiveGift}>{giftBusy?"Sending…":"Send gift"}</button></div>{giftNotice&&<p className="live-gift-notice">{giftNotice}</p>}</div>}
    </div>
  );}
