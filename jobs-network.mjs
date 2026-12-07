import https from 'node:https';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export function publicAddress(address) {
  if (isIP(address) === 4) {
    const [a,b] = address.split('.').map(Number);
    return !(a===0 || a===10 || a===127 || a>=224 || a===169&&b===254 || a===172&&b>=16&&b<=31 || a===192&&(b===168||b===0) || a===100&&b>=64&&b<=127 || a===198&&(b===18||b===19));
  }
  if (isIP(address) === 6) {
    const value=address.toLowerCase();
    // Accept global unicast only. This excludes loopback, link-local, mapped IPv4,
    // unique-local, multicast and translation addresses.
    return /^[23]/.test(value) && !value.startsWith('2001:db8:') && !value.startsWith('2002:');
  }
  return false;
}

export function publicUrl(value) {
  let url;try{url=new URL(value);}catch{throw Error('Enter a complete HTTPS website address.');}
  if(url.protocol!=='https:' || url.username || url.password || url.port && url.port!=='443' || !url.hostname.includes('.') || /\.(?:local|internal|localhost)$/i.test(url.hostname))throw Error('Use a public HTTPS website.');
  if(isIP(url.hostname.replace(/^\[|\]$/g,'')) && !publicAddress(url.hostname.replace(/^\[|\]$/g,'')))throw Error('Use a public HTTPS website.');
  url.hash='';return url;
}

export function companyWebsite(value){
  let url;try{url=new URL(value);}catch{throw Error('Add a complete employer website or careers URL.');}
  if(url.protocol==='http:')url.protocol='https:';
  return publicUrl(url.href);
}

export async function publicRequest(value,{maxBytes=32_000_000,timeout=20000,redirects=4,accept='application/json, text/html;q=0.9',resolveHost=lookup,request=https.request}={}) {
  const url=publicUrl(value),addresses=await resolveHost(url.hostname,{all:true});
  if(!addresses.length || addresses.some(row=>!publicAddress(row.address)))throw Error('This website does not resolve to a public address.');
  const response=await new Promise((resolve,reject)=>{
    // Pin the validated addresses to this connection, including redirects.
    const req=request(url,{headers:{'User-Agent':'AtlasJobs/1.0','Accept':accept},lookup:(_host,options,callback)=>options.all?callback(null,addresses):callback(null,addresses[0].address,addresses[0].family)},res=>{
      const chunks=[];let bytes=0;
      res.on('data',chunk=>{bytes+=chunk.length;if(bytes>maxBytes){res.destroy(Error('Job source response is too large.'));return;}chunks.push(chunk);});
      res.on('error',reject);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text:Buffer.concat(chunks).toString('utf8'),url:url.href}));
    });
    const timer=setTimeout(()=>req.destroy(Error('Job source timed out.')),timeout);
    req.on('error',reject);req.on('close',()=>clearTimeout(timer));req.end();
  });
  if([301,302,303,307,308].includes(response.status)) {
    if(!redirects || !response.headers.location)throw Error('Too many website redirects.');
    return publicRequest(new URL(response.headers.location,url).href,{maxBytes,timeout,redirects:redirects-1,accept,resolveHost,request});
  }
  if(response.status<200 || response.status>=300){const error=Error(`Job source returned HTTP ${response.status}.`);error.status=response.status;throw error;}
  return response;
}
