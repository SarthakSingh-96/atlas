import { publicRequest, publicUrl, companyWebsite } from './jobs-network.mjs';
import { boardFromUrl, plainText } from './jobs-adapters.mjs';

const decode=value=>String(value).replace(/&amp;/gi,'&').replace(/&quot;/gi,'"').replace(/&#(?:0*39|x0*27);/gi,"'").replace(/\\\//g,'/');
export function hiringPlatform(value){
  let host;try{host=publicUrl(value).hostname;}catch{return null;}
  for(const [pattern,name]of [[/(^|\.)harri\.com$/,'Harri'],[/(^|\.)culinaryagents\.com$/,'Culinary Agents'],[/(^|\.)workstream\.us$/,'Workstream'],[/(^|\.)(?:myworkdayjobs|myworkdaysite)\.com$/,'Workday'],[/(^|\.)icims\.com$/,'iCIMS'],[/(^|\.)(?:oraclecloud\.com|taleo\.net)$/,'Oracle Recruiting'],[/(^|\.)workable\.com$/,'Workable'],[/(^|\.)smartrecruiters\.com$/,'SmartRecruiters']])if(pattern.test(host))return name;
  return null;
}
export function pageLinks(html,base) {
  const links=new Map();
  for(const match of String(html).matchAll(/<(a|iframe|script)\b([^>]*?)(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))([^>]*)>([\s\S]*?)(?:<\/\1\s*>|(?=<)|$)/gi)){
    try{const url=publicUrl(new URL(decode(match[3]||match[4]||match[5]),base).href);links.set(url.href,plainText(match[7]||''));}catch{}
  }
  // Hosted-board embeds also appear as escaped JSON configuration values.
  for(const match of decode(html).matchAll(/https:\/\/(?:boards(?:-api)?\.greenhouse\.io|job-boards\.greenhouse\.io|(?:jobs|api)(?:\.eu)?\.lever\.co|(?:jobs|api)\.ashbyhq\.com)\/[^\s"'<>\\]+/gi)){
    const url=decode(match[0]);if(boardFromUrl(url))links.set(url,'');
  }
  return [...links].map(([url,label])=>({url,label}));
}

export function robotsAllowed(text,url,agent='atlasjobs') {
  const groups=[];let agents=[],rules=[],inRules=false;
  const flush=()=>{if(agents.length)groups.push({agents,rules});agents=[];rules=[];inRules=false;};
  for(const line of String(text).split(/\r?\n/)){
    const match=line.replace(/#.*/,'').match(/^\s*(user-agent|allow|disallow)\s*:\s*(.*?)\s*$/i);if(!match)continue;
    const key=match[1].toLowerCase(),value=match[2];
    if(key==='user-agent'){if(inRules)flush();agents.push(value.toLowerCase());}
    else if(agents.length){inRules=true;if(value)rules.push({allow:key==='allow',value});}
  }
  flush();const specific=groups.filter(group=>group.agents.some(value=>value!=='*'&&agent.includes(value))),applicable=specific.length?specific:groups.filter(group=>group.agents.includes('*'));
  const parsed=new URL(url),path=parsed.pathname+parsed.search;let best=null;
  for(const rule of applicable.flatMap(group=>group.rules)){
    const pattern=rule.value.replace(/[.+?^{}()|[\]\\]/g,'\\$&').replace(/\*/g,'.*').replace(/\$$/,'$');
    if(new RegExp('^'+pattern).test(path)&&(!best||rule.value.length>best.value.length||rule.value.length===best.value.length&&rule.allow))best=rule;
  }
  return best?best.allow:true;
}

export async function discoverBoards({website,careersUrl},{request=publicRequest,maxPages=8}={}) {
  if(careersUrl){const direct=boardFromUrl(careersUrl);if(direct)return {sources:[{...direct,evidence:{type:'provided-careers-url',url:publicUrl(careersUrl).href}}],pages:[],status:'connected'};}
  const start=companyWebsite(careersUrl||website),root=companyWebsite(website||careersUrl),baseHost=root.hostname.replace(/^(?:www|careers|jobs|stores|locations)\./,''),pending=[{url:start.href,depth:0}],visited=new Set(),robots=new Map(),sources=new Map(),unsupported=new Map(),failures=[];
  const sameSite=url=>{const host=new URL(url).hostname.replace(/^www\./,'');return host===baseHost||host.endsWith('.'+baseHost);};
  while(pending.length && visited.size<maxPages){
    const current=pending.shift();if(visited.has(current.url))continue;visited.add(current.url);
    try{
      const origin=new URL(current.url).origin;
      if(!robots.has(origin)){
        try{robots.set(origin,(await request(origin+'/robots.txt',{maxBytes:256000,accept:'text/plain'})).text);}catch(error){if(error.status===404)robots.set(origin,'');else throw error;}
      }
      if(!robotsAllowed(robots.get(origin),current.url)){failures.push('The website does not allow automated careers discovery.');continue;}
      const response=await request(current.url,{maxBytes:8_000_000,accept:'text/html'});
      const finalUrl=response.url||current.url;
      const redirectedPlatform=hiringPlatform(finalUrl);if(redirectedPlatform){unsupported.set(finalUrl,{name:redirectedPlatform,url:finalUrl});continue;}
      const redirectedBoard=boardFromUrl(finalUrl);if(redirectedBoard){sources.set(`${redirectedBoard.provider}:${redirectedBoard.region}:${redirectedBoard.board}`,{...redirectedBoard,evidence:{type:'website-link',website:root.href,url:current.url}});continue;}
      if(!sameSite(finalUrl)){failures.push('The careers page redirected to an unrelated website.');continue;}
      for(const item of pageLinks(response.text,finalUrl)){
        const board=boardFromUrl(item.url);
        if(board){sources.set(`${board.provider}:${board.region}:${board.board}`,{...board,evidence:{type:'website-link',website:root.href,url:finalUrl}});continue;}
        const platform=hiringPlatform(item.url);if(platform){unsupported.set(item.url,{name:platform,url:item.url});continue;}
        if(current.depth<2&&sameSite(item.url)&&/career|\bjobs?\b|join.{0,15}team|work.with.us/i.test(item.url+' '+item.label)&&pending.length<30)pending.push({url:item.url,depth:current.depth+1});
      }
    }catch(error){failures.push(error.message||'The employer website could not be reached.');}
    if(sources.size>=6)break;
  }
  return {sources:[...sources.values()].slice(0,6),unsupportedSources:[...unsupported.values()].slice(0,12),pages:[...visited],status:sources.size?'connected':failures.length&&!unsupported.size?'error':'unsupported',error:failures[0]||null};
}
