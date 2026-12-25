// MEDIDA DOS SHADERS (GLSL) por tela cheia: o mesmo trecho de shader de uma versão antiga (git) e da atual, desenhado 1280×720 no
// WebGL do navegador dos testes. Na placa simulada (SwiftShader) mede a conta por pixel — a proporção é o que vale, não os ms.
//   node tests/glsl_bench.cjs [ref antiga]      (padrão: a versão anterior à otimização dos shaders)
const fs=require('fs'), path=require('path'), { execSync }=require('child_process');
const ROOT=path.join(__dirname,'..'), REF=process.argv[2]||'f1b2a92';
const at=(f,old)=>old?execSync(`git show ${REF}:${f}`,{cwd:ROOT,encoding:'utf8',maxBuffer:64<<20}):fs.readFileSync(path.join(ROOT,f),'utf8'); const { chromium } = require('playwright');
function fnSrc(src, sig){ const i=src.indexOf(sig); if(i<0) throw new Error('missing '+sig); let j=src.indexOf('{',i), d=0, k=j; for(;k<src.length;k++){ if(src[k]=='{')d++; else if(src[k]=='}'){ d--; if(!d) break; } } return src.slice(i,k+1); }
function tmpl(src,key){ const i=src.indexOf(key+': `')+key.length+3; return src.slice(i, src.indexOf('`', i)); }
const water=(f)=>{ const s=at(f[0],f[1]); return `precision highp float; uniform float wSmooth; uniform sampler2D shoreClock; float wFoam=0.0;
${fnSrc(s,'float wHash(vec2 p)')}\n${fnSrc(s,'float wNoise(vec2 p)')}\n${fnSrc(s,'float wStep(')}\n${fnSrc(s,'vec2 wHash2(')}\n${fnSrc(s,'float wLace(')}\n${fnSrc(s,'vec3 shoreColor(')}
void main(){ vec2 q=gl_FragCoord.xy*0.06; float s=gl_FragCoord.x/1280.0*14.0-4.0; gl_FragColor=vec4(shoreColor(vec3(0.2,0.3,0.4),vec3(0.6,0.5,0.4),q,s,s),1.0); }`; };
const cloth=(f)=>{ const s=at(f[0],f[1]); return `#extension GL_OES_standard_derivatives : enable
precision highp float; uniform float dist;
${fnSrc(s,'float fh(vec2 p)')}\n${fnSrc(s,'float fn(vec2 p)')}\n${fnSrc(s,'float aa(float per')}\n${fnSrc(s,'float fabric(float kind')}
void main(){ vec2 u=gl_FragCoord.xy/vec2(1280.0,720.0); vec3 rp=vec3(u.x*0.6-0.3, 0.1, u.y*1.6)*dist; float w=length(fwidth(rp)); float k=3.0+floor(u.x*4.0); gl_FragColor=vec4(vec3(fabric(k,rp,w)),1.0); }`; };
// (the pieces of the final pass that live in gfx/FilmPost.ts, from the same version)
const grade=(f)=>tmpl(at(f[0],f[1]),'GRADE_FS').replace(/\$\{FilmPost\.(\w+)\}/g,(m,k)=>tmpl(at('src/gfx/FilmPost.ts',f[1]),k));
(async()=>{
  const b=await chromium.launch(); const p=await b.newPage({viewport:{width:1280,height:720}});
  await p.setContent('<canvas id=c width=1280 height=720></canvas>');
  const run=(fs_,uni,label)=>p.evaluate(([fs_,uni,label])=>{
    const gl=document.getElementById('c').getContext('webgl',{antialias:false}); gl.getExtension('OES_standard_derivatives');
    const sh=(t,s)=>{const o=gl.createShader(t); gl.shaderSource(o,s); gl.compileShader(o); if(!gl.getShaderParameter(o,gl.COMPILE_STATUS)) throw new Error(label+': '+gl.getShaderInfoLog(o)); return o;};
    const pr=gl.createProgram(); gl.attachShader(pr,sh(gl.VERTEX_SHADER,'attribute vec2 a; varying vec2 vUV; void main(){vUV=a*0.5+0.5; gl_Position=vec4(a,0,1);}')); gl.attachShader(pr,sh(gl.FRAGMENT_SHADER,fs_)); gl.linkProgram(pr); gl.useProgram(pr);
    const bf=gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER,bf); gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW); const al=gl.getAttribLocation(pr,'a'); gl.enableVertexAttribArray(al); gl.vertexAttribPointer(al,2,gl.FLOAT,false,0,0);
    const tx=gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D,tx); const d=new Uint8Array(256*256*4).map((_,i)=>(i*37)&255); gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,256,256,0,gl.RGBA,gl.UNSIGNED_BYTE,d); gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    for(const [k,v] of Object.entries(uni)){ const l=gl.getUniformLocation(pr,k); if(!l) continue; if(typeof v==='number') gl.uniform1f(l,v); else gl['uniform'+v.length+'fv'](l,v); }
    const draw=()=>{gl.drawArrays(gl.TRIANGLE_STRIP,0,4); gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));};
    for(let i=0;i<3;i++) draw(); const T=[]; for(let i=0;i<12;i++){ const t=performance.now(); draw(); T.push(performance.now()-t);} T.sort((a,b)=>a-b); return T[6];
  },[fs_,uni,label]);
  const G={contrast:1.05,saturation:1.1,soften:0.25,bloom:0.3,lift:0.02,roll:0.5,warm:0.03,vig:0.3,hiT:[1,1,1],loT:[1,1,1],darkSat:1,texel:[1/1280,1/720],crt:[-1,0,0,0],crtAb:0,screen:[1280,720],bloomK:0,film:[1.08,0.82,2.6,0],balance:[0.985,1,1.015],cut:[0,0.3,0],fill:[0,0.3,0.08],squeeze:1};
  const out=[];
  for (const [name,o,n,u] of [['gradação',grade(['src/render/Lighting.js',1]),grade(['src/render/Lighting.js',0]),G],['espuma da praia',water(['src/render/WaterPlugin.js',1]),water(['src/render/WaterPlugin.js',0]),{wSmooth:1}],['pano (perto)',cloth(['src/art/Char3D.js',1]),cloth(['src/art/Char3D.js',0]),{dist:0.3}],['pano (meia distância)',cloth(['src/art/Char3D.js',1]),cloth(['src/art/Char3D.js',0]),{dist:30}]]) {
    const a=[],c=[];
    try { for(let r=0;r<3;r++){ a.push(await run(o,u,name+' old')); c.push(await run(n,u,name+' new')); } }
    catch(e){ out.push(`${name}: não compila fora do jogo (${String(e.message).split('\n')[0].slice(0,120)})`); continue; }
    a.sort((x,y)=>x-y); c.sort((x,y)=>x-y); out.push(`${name}: antes ${a[1].toFixed(1)} ms, depois ${c[1].toFixed(1)} ms (${((1-c[1]/a[1])*100).toFixed(0)}% menos) por tela cheia 1280×720`);
  }
  console.log(out.join('\n')); await b.close();
})().catch(e=>{console.error(e.message); process.exit(1);});
