export default {
  async fetch(request, env) {
    const origin = 'https://ledgerdesk-workspace.onrender.com';
    const address = request.headers.get('CF-Connecting-IP');
    if (request.method !== 'GET' || new URL(request.url).pathname !== '/proof' || request.headers.get('Origin') !== origin || !address || !request.cf || !env.VISITOR_KEY || request.headers.has('CF-Worker') || address === '2a06:98c0:3600::103') return new Response(null,{status:403});
    let network = address;
    if (address.includes(':')) {
      const [a,b=''] = address.split('::');
      const start = a ? a.split(':') : [], end = b ? b.split(':') : [];
      network = [...start,...Array(8-start.length-end.length).fill('0'),...end].slice(0,4).join(':')+'/64';
    }
    const encode = s => new TextEncoder().encode(s);
    const key = await crypto.subtle.importKey('raw',encode(env.VISITOR_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);
    const sign = async s => Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,encode(s))), v=>v.toString(16).padStart(2,'0')).join('');
    const body = 'v1.'+Math.floor(Date.now()/1000)+'.'+await sign('network:'+network);
    return new Response(body+'.'+await sign(body),{headers:{'Access-Control-Allow-Origin':origin,'Cache-Control':'no-store','Content-Type':'text/plain','Vary':'Origin'}});
  }
};
