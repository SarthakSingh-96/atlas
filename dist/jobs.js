(() => {
  let current;
  const node=(tag,text,className)=>{const element=document.createElement(tag);if(text!==undefined)element.textContent=text;if(className)element.className=className;return element;};
  const safeLink=value=>{try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:'';}catch{return '';}};
  const providerName=value=>({greenhouse:'Greenhouse',lever:'Lever',ashby:'Ashby'}[value]||'Employer careers page');
  const date=value=>{const parsed=new Date(value);return Number.isFinite(parsed.getTime())?parsed.toLocaleString():'Not checked';};
  function salaryText(salary){
    if(!salary||salary.min===null&&salary.max===null)return '';
    const format=value=>{if(!Number.isFinite(value))return '';try{return new Intl.NumberFormat(undefined,{style:'currency',currency:salary.currency,maximumFractionDigits:0}).format(value);}catch{return `${value.toLocaleString()} ${salary.currency||''}`.trim();}};
    return [salary.min!==null?format(salary.min):'',salary.max!==null&&salary.max!==salary.min?format(salary.max):''].filter(Boolean).join(' – ')+(salary.period?` / ${salary.period}`:'');
  }
  function cancel(){if(current){current.alive=false;current.controller?.abort();clearTimeout(current.timer);clearTimeout(current.debounce);current=null;}}
  function mount(container,context){
    if(!container)return;
    const key=JSON.stringify([context.companyId,context.company,context.website||'']);
    if(current?.container===container&&current.key===key)return;
    cancel();const state=current={container,key,context,alive:true,page:0,query:'',location:'',workplace:'',version:0,polls:0,autoStarted:false};
    container.classList.add('jobs-widget');
    container.innerHTML='<p class="jobs-scope">Company-wide openings. A job is linked to this branch only when the employer provides a matching address.</p><p class="jobs-status" role="status" aria-live="polite">Loading job sources…</p><div class="jobs-actions"><button type="button" data-action="find">Find openings</button><button type="button" data-action="refresh" hidden>Refresh openings</button><button type="button" data-action="connect">Add careers page</button></div><form class="jobs-connect" hidden><label>Employer careers page URL<input type="url" name="careersUrl" required placeholder="https://…" aria-label="Employer careers page URL"></label><button type="submit">Connect page</button></form><div class="jobs-filters" hidden><label>Job title or keyword<input type="search" name="jobQuery" placeholder="Search openings"></label><label>Location in posting<input type="search" name="jobLocation" placeholder="e.g. London"></label><label>Workplace<select name="workplace"><option value="">All workplaces</option><option value="onsite">On-site</option><option value="hybrid">Hybrid</option><option value="remote">Remote</option><option value="unknown">Not specified</option></select></label></div><div class="jobs-results"></div><div class="jobs-pagination" hidden><button type="button" data-action="prev">Previous jobs</button><span></span><button type="button" data-action="next">Next jobs</button></div><div class="jobs-sources"></div>';
    const select=selector=>container.querySelector(selector),status=select('.jobs-status'),results=select('.jobs-results'),form=select('.jobs-connect');
    if(context.locationId){const label=node('label','Show jobs'),scope=node('select');scope.append(Object.assign(node('option','Across this company'),{value:''}),Object.assign(node('option','Matched to this address'),{value:context.locationId}));label.append(scope);select('.jobs-filters').append(label);scope.onchange=()=>{state.locationId=scope.value;state.page=0;load();};}
    const active=()=>state.alive&&container.isConnected&&!container.closest?.('#detail')?.hidden;
    const message=text=>{if(active())status.textContent=text;};
    function schedule(){clearTimeout(state.timer);if(state.polls++<150)state.timer=setTimeout(load,2000);else message('The import is taking longer than expected. Reopen this company to check its progress.');}
    function render(data){
      state.data=data;const pending=!!data.pending;
      const connected=data.sources.length>0;
      select('[data-action="find"]').hidden=connected;
      select('[data-action="refresh"]').hidden=!connected;
      for(const button of container.querySelectorAll('.jobs-actions button,.jobs-connect button'))button.disabled=pending;
      select('.jobs-filters').hidden=!connected;select('.jobs-pagination').hidden=!data.total;
      const total=data.total.toLocaleString();
      status.textContent=pending?`${data.pending==='queued'?'Queued':'Checking'} employer job sources… ${total} saved matching openings.`:
        data.status==='unconnected'?'Job sources are not connected. This does not mean the company is not hiring.':
        data.status==='unsupported'?'No supported job board was found on the checked pages. Add an employer careers page to try another source.':
        data.status==='error'?'The latest check failed. Saved openings remain available; check the employer’s page for current availability.':
        data.status==='pending'?'A careers source is connected and waiting for its first successful refresh.':
        data.status==='stale'?`${total} matching openings. These sources have not been refreshed in over a day.`:
        data.total?`${total} matching openings from connected employer sources.`:state.locationId?'No published jobs have been matched to this address. Choose Across this company to see other openings.':'No matching published openings were found in the connected sources. Try clearing the filters.';
      results.replaceChildren();
      for(const job of data.jobs){
        const card=node('article',undefined,'job-card'),title=node('h4',job.title),meta=node('p',[...job.locations.map(location=>location.text).filter(Boolean),job.workplace!=='unknown'?job.workplace:'',job.employmentType].filter(Boolean).join(' · '),'job-meta');
        card.append(title,meta);const pay=salaryText(job.salary);if(pay)card.append(node('p',pay,'job-pay'));
        if(job.possiblyClosed)card.append(node('p','This posting was absent from the latest check. Confirm availability on the employer’s page.','job-notice'));
        if(job.description){const details=node('details'),summary=node('summary','Read description'),description=node('p',job.description,'job-description');details.append(summary,description);card.append(details);}
        const href=safeLink(job.applyUrl||job.jobUrl);if(href){const apply=node('a','View job / apply ↗','job-apply');apply.href=href;apply.target='_blank';apply.rel='noopener noreferrer';card.append(apply);}
        card.append(node('small',`Source: ${[...new Set(job.sources.map(source=>providerName(source.provider)))].join(', ')} · Last seen ${date(job.lastSeenAt)}`));results.append(card);
      }
      const pages=Math.max(1,Math.ceil(data.total/data.limit));select('.jobs-pagination span').textContent=`${data.page+1} / ${pages}`;
      select('[data-action="prev"]').disabled=pending||data.page===0;select('[data-action="next"]').disabled=pending||data.page+1>=pages;
      const sources=select('.jobs-sources');sources.replaceChildren();
      for(const source of data.sources){
        const line=node('p'),link=node('a',`${providerName(source.provider)} careers ↗`);link.href=safeLink(source.careersUrl);link.target='_blank';link.rel='noopener noreferrer';line.append(link,node('span',` · Last successful check: ${date(source.lastSuccessAt)}${source.evidence.type==='provided-careers-url'?' · Careers page supplied by user':''}${source.error?' · Refresh failed':''}`));sources.append(line);
      }
      if(data.error)sources.append(node('p',data.error,'job-notice'));
      for(const source of data.discoveryDetails?.unsupportedSources||[]){const href=safeLink(source.url);if(!href)continue;const line=node('p'),link=node('a',`View ${source.name} careers page ↗`);link.href=href;link.target='_blank';link.rel='noopener noreferrer';line.append(link,node('span',' · Found on the website; importing this hiring platform needs another connector.'));sources.append(line);}
      const summary=container.parentElement?.tagName==='DETAILS'?container.parentElement.querySelector('summary'):null;if(summary)summary.textContent=`Job openings${connected?' · '+total:''}`;
      if(pending)schedule();
      else if(data.status==='unconnected'&&!data.lastDiscoveryAt&&context.website&&!state.autoStarted){state.autoStarted=true;connect();}
    }
    async function load(){
      if(!active())return;const version=++state.version;state.controller?.abort();const controller=state.controller=new AbortController();
      const params=new URLSearchParams({companyId:context.companyId,page:state.page,limit:10,q:state.query,location:state.location,workplace:state.workplace,locationId:state.locationId||''});
      try{const response=await fetch('/api/jobs?'+params,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])}),data=await response.json();if(!response.ok)throw Error(data.error||'Job listings could not load.');if(!active()||version!==state.version)return;if(!Array.isArray(data.jobs)||!Array.isArray(data.sources))throw Error('Job listings returned an invalid response.');if(state.page>0&&state.page*data.limit>=data.total){state.page=Math.max(0,Math.ceil(data.total/data.limit)-1);load();return;}render(data);}
      catch(error){if(active()&&version===state.version&&error.name!=='AbortError')message(`${error.message} Use Find openings or Refresh openings to retry.`);}
    }
    async function connect(careersUrl='',refresh=false){
      if(!context.companyId){message('Select an identified company to connect job sources.');return;}
      message(refresh?'Queuing a refresh…':'Finding the employer’s careers board…');
      for(const button of container.querySelectorAll('.jobs-actions button,.jobs-connect button'))button.disabled=true;
      try{const response=await fetch('/api/jobs/'+(refresh?'refresh':'discover'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...context,careersUrl}),signal:AbortSignal.timeout(60000)}),data=await response.json();if(!response.ok)throw Error(data.error||'Could not connect this careers page.');if(active()){form.hidden=true;state.polls=0;await load();}}
      catch(error){message(error.message);}
      finally{if(active())for(const button of container.querySelectorAll('.jobs-actions button,.jobs-connect button'))button.disabled=!!state.data?.pending;}
    }
    select('[data-action="find"]').onclick=()=>connect();select('[data-action="refresh"]').onclick=()=>connect('',true);
    select('[data-action="connect"]').onclick=()=>{form.hidden=!form.hidden;if(!form.hidden)form.elements.careersUrl.focus();};
    form.onsubmit=event=>{event.preventDefault();connect(form.elements.careersUrl.value.trim());};
    for(const[name,key]of [['jobQuery','query'],['jobLocation','location'],['workplace','workplace']])select(`[name="${name}"]`).addEventListener(name==='workplace'?'change':'input',event=>{state[key]=event.target.value;state.page=0;++state.version;state.controller?.abort();clearTimeout(state.timer);clearTimeout(state.debounce);state.debounce=setTimeout(load,250);});
    select('[data-action="prev"]').onclick=()=>{if(state.page>0){state.page--;load();}};select('[data-action="next"]').onclick=()=>{state.page++;load();};
    if(!context.companyId){message('Job sources need an identified company. Open this employer from company search to connect its careers page.');return;}
    load();
  }
  window.atlasJobs={mount,cancel};
})();
