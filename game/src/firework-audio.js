// Small procedural sounds for the six New Year props. No recordings, network
// requests or per-spark audio packets are needed. Existing aerials stay silent.
const durations={rocket:4.5,jellyfish:8,groundspinner:8.5,wheel:12,candle:14,crackers:8};
const continuous={rocket:{start:.16,end:1.36,type:'whistle'},jellyfish:{start:.05,end:5.2,type:'whirr'},
    groundspinner:{start:.05,end:7.2,type:'hiss'},wheel:{start:.05,end:10.9,type:'hiss'}};
const soundEnds={rocket:1.52,jellyfish:5.2,groundspinner:7.2,wheel:10.9,candle:11.28,crackers:4.45};
function hash(text){let h=0;for(const c of String(text))h=(Math.imul(h,31)+c.charCodeAt(0))>>>0;return h;}
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));

export function createFireworkAudio({target=globalThis.document,
    Context=globalThis.AudioContext||globalThis.webkitAudioContext}={}){
    let context,master,noise,active=true,enabled=true,volume=.35,unlocked=false,disposed=false,offset=0;
    let boxes=[],autoSuspended=false;
    const lastListener={x:0,y:0,z:0};
    const tracks=new Map(),voices=new Set();
    function stopVoice(voice){
        if(!voices.delete(voice))return;
        try{voice.source.stop();}catch{}
        try{voice.source.disconnect();voice.filter?.disconnect();voice.gain.disconnect();}catch{}
    }
    function stopAll(){
        for(const voice of [...voices])stopVoice(voice);
        for(const track of tracks.values())track.started.delete('continuous');
    }
    function setMaster(){if(master&&context)master.gain.setTargetAtTime(volume*.75,context.currentTime,.025);}
    function resetAnchors(){for(const track of tracks.values())track.age=null;}
    function sleep(){
        autoSuspended=true;
        if(context&&context.state!=='suspended')try{context.suspend()?.catch?.(()=>{});}catch{}
    }
    function hasAudibleCandidate(){
        const now=Date.now()+offset;
        return boxes.some(box=>{const age=(now-box.litAt)*.001;
            return age>=0&&age<soundEnds[box.shape]&&Math.hypot(box.x-lastListener.x,box.y-lastListener.y,box.z-lastListener.z)<=75;
        });
    }
    function sleepIfIdle(){
        if(!context||voices.size||hasAudibleCandidate())return false;
        sleep();
        return true;
    }
    function resume(){
        if(!context||!unlocked||!active||!enabled||volume<=0)return;
        if(sleepIfIdle())return;
        autoSuspended=false;
        try{context.resume()?.catch?.(()=>{});}catch{}
    }
    function unlock(){
        if(disposed||!active||!enabled||volume<=0||!Context)return;
        if(unlocked){resume();return;}
        if(!context){
            try{
                context=new Context({latencyHint:'interactive'});master=context.createGain();master.connect(context.destination);
                const length=Math.max(8000,Math.floor(context.sampleRate||44100));noise=context.createBuffer(1,length,context.sampleRate||44100);
                const data=noise.getChannelData(0);let state=0x38d4207b;
                for(let i=0;i<data.length;i++){state=(Math.imul(state,1664525)+1013904223)>>>0;data[i]=(state/2147483648-1)*.8;}
                setMaster();
            }catch{context=master=noise=undefined;return;}
        }
        unlocked=true;resume();resetAnchors();
    }
    target?.addEventListener?.('pointerdown',unlock,{passive:true});
    target?.addEventListener?.('keydown',unlock,{passive:true});

    function voice(type,seconds,phase,attenuation,owner,eventSeed){
        if(!context||!active||!enabled||volume<=0||seconds<.025||attenuation<.008)return false;
        const now=context.currentTime;
        for(const old of [...voices])if(old.ends<=now)stopVoice(old);
        const level=type==='whistle'?.17:type==='whirr'?.065:type==='hiss'?.09:type==='pip'?.15:type==='crack'?.26:.40;
        const priority=attenuation*level;
        if(voices.size>=4){
            const weakest=[...voices].sort((a,b)=>a.priority-b.priority)[0];
            if(priority<=weakest.priority)return false;stopVoice(weakest);
        }
        let source,filter,gain,entry;
        try{
            gain=context.createGain();gain.connect(master);
            filter=context.createBiquadFilter();filter.connect(gain);
            const tonal=['whistle','whirr','pip'].includes(type);
            if(tonal){
                source=context.createOscillator();source.type=type==='whistle'?'triangle':type==='whirr'?'sawtooth':'sine';
                const from=type==='whistle'?950+phase*1250:type==='whirr'?180+Math.min(1,phase)*150:350;
                const to=type==='whistle'?2450:type==='whirr'?230:130;
                source.frequency.setValueAtTime(from,now);source.frequency.linearRampToValueAtTime(to,now+seconds);
                filter.type='lowpass';filter.frequency.value=type==='whirr'?850:3600;
            }else{
                source=context.createBufferSource();source.buffer=noise;source.loop=type==='hiss';
                filter.type=type==='crack'?'highpass':'lowpass';
                filter.frequency.value=type==='crack'?900:type==='hiss'?1800:2500;
            }
            source.connect(filter);
            const strength=priority*(.82+(eventSeed%19)/100);
            gain.gain.setValueAtTime(.0001,now);
            gain.gain.linearRampToValueAtTime(strength,now+Math.min(.025,seconds*.18));
            gain.gain.setValueAtTime(strength,now+Math.max(.005,seconds-Math.min(.09,seconds*.45)));
            gain.gain.exponentialRampToValueAtTime(.0001,now+seconds);
            entry={source,filter,gain,owner,priority,level,baseLevel:level*(.82+(eventSeed%19)/100),
                continuous:['whistle','whirr','hiss'].includes(type),ends:now+seconds};voices.add(entry);
            source.onended=()=>{
                if(!voices.delete(entry))return;
                try{source.disconnect();filter.disconnect();gain.disconnect();}catch{}
                sleepIfIdle();
            };
            if(tonal)source.start(now);else source.start(now,(eventSeed%700)/1000);
            source.stop(now+seconds);return true;
        }catch{
            if(entry)voices.delete(entry);
            try{source?.disconnect();filter?.disconnect();gain?.disconnect();}catch{}
            return false;
        }
    }
    function eventTimes(shape){
        if(shape==='rocket')return [{at:1.36,type:'pop',duration:.16}];
        if(shape==='candle')return Array.from({length:8},(_,i)=>({at:.3+i*1.55,type:'pip',duration:.13}));
        if(shape==='crackers')return Array.from({length:36},(_,i)=>({at:.12+i*.12,type:'crack',duration:.065+(i%4)*.009}));
        return [];
    }
    const events=Object.fromEntries(Object.keys(durations).map(shape=>[shape,eventTimes(shape)]));
    return {
        setBoxes(list,clockOffset=0){
            offset=Number.isFinite(clockOffset)?clockOffset:0;
            boxes=(Array.isArray(list)?list:[]).filter(b=>b&&Object.hasOwn(durations,b.shape)&&
                [b.x,b.y,b.z,b.litAt].every(Number.isFinite)&&b.litAt>0).slice(0,32);
            const keys=new Set(boxes.map(b=>String(b.id)+':'+b.litAt));
            for(const key of tracks.keys())if(!keys.has(key))tracks.delete(key);
            for(const v of [...voices])if(!keys.has(v.owner))stopVoice(v);
            resume();
        },
        setVolume(value){
            const previous=volume;
            volume=Number.isFinite(Number(value))?clamp(Number(value),0,1):.35;setMaster();
            if(previous===0||volume===0)resetAnchors();
            if(!volume){stopAll();sleep();}else resume();
        },
        setEnabled(value){enabled=!!value;if(!enabled){stopAll();sleep();}else resume();resetAnchors();},
        setActive(value){
            const next=!!value;if(next===active)return;active=next;resetAnchors();
            if(!active){stopAll();try{context?.suspend()?.catch?.(()=>{});}catch{}}
            else resume();
        },
        update(listener){
            if(listener&&[listener.x,listener.y,listener.z].every(Number.isFinite))Object.assign(lastListener,listener);
            if(disposed||!context||!unlocked||!active||!enabled||volume<=0)return;
            const now=Date.now()+offset;
            for(const old of [...voices])if(old.ends<=context.currentTime)stopVoice(old);
            if(sleepIfIdle())return;
            if(context.state==='suspended'){if(autoSuspended)resume();return;}
            for(const box of boxes){
                const key=String(box.id)+':'+box.litAt,age=(now-box.litAt)*.001;
                if(age<0||age>=durations[box.shape])continue;
                let track=tracks.get(key);
                if(!track){track={age:null,started:new Set()};tracks.set(key,track);}
                const delta=track.age===null?0:age-track.age;
                const discontinuity=track.age===null||delta<0||delta>.45;
                if(delta<0||delta>.45){
                    for(const old of [...voices])if(old.owner===key)stopVoice(old);
                    track.started.delete('continuous');
                }
                // A new/late listener only hears present continuous sound. No
                // historical explosions are replayed after a tab or room switch.
                const previous=discontinuity?age:track.age;track.age=age;
                const distance=Math.hypot(box.x-lastListener.x,box.y-lastListener.y,box.z-lastListener.z);
                if(distance>75){
                    for(const old of [...voices])if(old.owner===key)stopVoice(old);
                    track.started.delete('continuous');continue;
                }
                const attenuation=1/(1+(distance/14)**2),seed=hash(key);
                for(const old of voices)if(old.owner===key&&old.continuous&&old.ends-context.currentTime>.12){
                    old.priority=attenuation*old.level;
                    old.gain.gain.setTargetAtTime(old.baseLevel*attenuation,context.currentTime,.04);
                }
                const loop=continuous[box.shape];
                if(loop&&age>=loop.start&&age<loop.end&&!track.started.has('continuous')){
                    if(voice(loop.type,loop.end-age,(age-loop.start)/(loop.end-loop.start),attenuation,key,seed))track.started.add('continuous');
                }
                if(discontinuity)continue;
                for(const [i,event] of events[box.shape].entries()){
                    if(event.at<=previous||event.at>age||age-event.at>.14||track.started.has(i))continue;
                    track.started.add(i);voice(event.type,event.duration,0,attenuation,key,seed+i*31);
                }
            }
            sleepIfIdle();
        },
        suspend(){this.setActive(false);},
        dispose(){
            if(disposed)return;disposed=true;stopAll();boxes=[];tracks.clear();
            target?.removeEventListener?.('pointerdown',unlock);target?.removeEventListener?.('keydown',unlock);
            try{context?.close()?.catch?.(()=>{});}catch{}
        },
        stats:()=>({unlocked,active,enabled,volume,voices:voices.size,tracked:tracks.size,contextCreated:!!context,maxVoices:4}),
    };
}
