const routes={
    school:()=>import('./school.mjs').then(module=>module.School),
    book:()=>import('./book.mjs').then(module=>module.Book),
    tactics:()=>import('./tactics.mjs').then(module=>module.Tactics),
    bots:()=>import('./bot-play.mjs').then(module=>module.BotPlay),
    study:()=>import('./study.mjs').then(module=>module.Study),
    insights:()=>import('./practice-insights.mjs').then(module=>module.PracticeInsights)
};

export class PracticeWorkspace {
    constructor({available,say,onGame,onOpen,history,bookPromise,username}) {
        this.options={openSchool:()=>this.show("school",{focus:true}),available,say,onGame,onOpen,history,bookPromise,username};
        this.active=false;
        this.current='menu';
        this.panels=new Map([...document.querySelectorAll('[data-practice-screen]')].map(panel=>[panel.dataset.practiceScreen,panel]));
        this.controllers=new Map();
        this.loading=new Map();
        document.querySelectorAll('[data-practice]').forEach(button=>{
            button.addEventListener('click',()=>this.show(button.dataset.practice,{focus:true}));
        });
        const motion=document.getElementById('practiceMotion');
        motion.checked=localStorage.getItem('chesslens.piece-motion')!=='off';
        motion.addEventListener('change',()=>localStorage.setItem('chesslens.piece-motion',motion.checked?'on':'off'));
        document.addEventListener('visibilitychange',()=>this.sync());
    }

    setActive(active) {
        if (this.active===active) return;
        this.active=active;
        this.sync();
    }

    sync() {
        const next=this.active && !document.hidden ? this.controllers.get(this.current) : null;
        if (this.controller!==next) {
            this.controller?.setActive(false);
            this.controller=next;
            this.controller?.setActive(true);
        }
        this.refreshAvailability();
    }

    refreshAvailability() {
        if (!this.active) return;
        const available=this.options.available();
        document.getElementById('practiceBusy').hidden=available || this.current==='menu' || this.current==='insights';
        this.controller?.refreshAvailability?.();
    }

    async show(name,{focus=false}={}) {
        if (!this.panels.has(name)) return;
        this.current=name;
        for (const [id,panel] of this.panels) panel.hidden=id!==name;
        document.getElementById('practiceBack').hidden=name==='menu';
        const host=this.panels.get(name);
        if (focus) {
            document.getElementById('practiceTop').scrollIntoView({block:'start'});
            host.focus({preventScroll:true});
        }
        this.sync();
        if (!routes[name] || this.controllers.has(name)) return;
        if (this.loading.has(name)) return;
        const status=document.createElement('p');
        status.className='practice-empty';
        status.setAttribute('role','status');
        status.textContent='Открываю тренировку…';
        host.replaceChildren(status);
        const request=routes[name]();
        this.loading.set(name,request);
        try {
            const Controller=await request;
            host.replaceChildren();
            this.controllers.set(name,new Controller({host,...this.options}));
        } catch {
            status.textContent='Не удалось открыть этот раздел.';
            const retry=document.createElement('button');
            retry.type='button';
            retry.textContent='Повторить';
            retry.onclick=()=>this.show(name);
            host.replaceChildren(status,retry);
        } finally {
            this.loading.delete(name);
            this.sync();
        }
    }
}
