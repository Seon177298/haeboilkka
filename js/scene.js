// 한 자리에서 본 하늘·구름·바다·지형을 그리는 WebGL2 장면. 외부 라이브러리를 쓰지 않는다.
import { AZ_N, MASK_AZ, MASK_D } from './horizon.js';
import { SKY_N, unpackSkyline } from './skyline.js';

const VS = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = p*.5+.5; gl_Position = vec4(p,0.,1.); }`;

// 대기 산란: 레일리 + 미 + 오존. 단위 km.
const ATMO = `
const float RG=6371., RT=6471.;
const vec3 BR=vec3(5.8e-3,13.56e-3,33.1e-3);
const vec3 BO=vec3(.65e-3,1.88e-3,.085e-3);
uniform float uMie;
vec2 hitR(vec3 o, vec3 d, float r){ float b=dot(o,d), c=dot(o,o)-r*r, h=b*b-c; if(h<0.) return vec2(-1.); h=sqrt(h); return vec2(-b-h,-b+h); }
vec3 dens(float h){ return vec3(exp(-h/8.), exp(-h/1.2), max(0.,1.-abs(h-25.)/15.)); }
vec3 ext(vec3 q){ return BR*q.x + vec3(uMie*1.1)*q.y + BO*q.z; }
vec3 trans(vec3 o, vec3 d){
  vec2 g=hitR(o,d,RG-6.); if(g.x>0.) return vec3(0.);
  float L=hitR(o,d,RT).y, s=L/12.; vec3 q=vec3(0.);
  for(int i=0;i<12;i++){ q+=dens(max(0.,length(o+d*(float(i)+.5)*s)-RG))*s; }
  // 지면에 스치는 빛은 부드럽게 사라진다
  float m=dot(o,d); float low=sqrt(max(0.,dot(o,o)-m*m))-RG;
  return exp(-ext(q))*(m<0.?smoothstep(-6.,1.5,low):1.);
}`;

const SKY_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform float uSunEl, uEyeKm; ${ATMO}
void main(){
  float el=uv.y*uv.y*1.5708, az=uv.x*3.14159;
  vec3 d=vec3(sin(az)*cos(el), sin(el), cos(az)*cos(el));
  vec3 s=vec3(0., sin(uSunEl), cos(uSunEl));
  vec3 p0=vec3(0.,RG+max(.01,uEyeKm),0.);
  float L=hitR(p0,d,RT).y, mu=dot(d,s);
  float pr=.0596831*(1.+mu*mu), g=.78, g2=g*g;
  float pm=.1193662*(1.-g2)*(1.+mu*mu)/((2.+g2)*pow(1.+g2-2.*g*mu,1.5));
  vec3 q=vec3(0.), c=vec3(0.); float prev=0.;
  for(int i=0;i<30;i++){
    float t1=L*pow((float(i)+1.)/30.,2.), t=.5*(prev+t1), ds=t1-prev; prev=t1;
    vec3 p=p0+d*t; vec3 r=dens(max(0.,length(p)-RG));
    q+=r*ds;
    vec3 T=exp(-ext(q)), S=trans(p,s);
    // 여러 번 산란한 빛의 근사: 위쪽 대기를 지나온 빛이 고르게 퍼진 몫
    vec3 ms=trans(p+normalize(p)*9.,s)*.055;
    c+=T*(BR*r.x*(S*pr+ms)+uMie*r.y*(S*pm+ms))*ds;
  }
  o=vec4(sqrt(c*20./(1.+c*20.)),1.);
}`;

const FS = `#version 300 es
precision highp float; precision highp sampler2D; in vec2 uv; out vec4 o;
uniform vec2 uRes; uniform float uYaw,uPitch,uFov,uSunAz,uSunEl,uEye,uDip,uTime,uExp,uVis,uSeed,uWind;
uniform float uGloom,uSunCover,uGrey; uniform vec3 uCloud, uSunCol, uL0, uL1, uL2;
uniform sampler2D uSky,uHor,uNoise,uMask,uTown;
const float PI=3.14159265, D=57.2957795, ER=6371000.;
vec3 skyAt(float el, float daz){ vec2 t=vec2(abs(daz)/PI, sqrt(clamp(el,0.,1.5708)/1.5708)); vec3 e=texture(uSky,clamp(t,.004,.996)).rgb; e*=e; return e/(1.0005-e)/20.; }
float wrapA(float a){ return mod(a+PI,2.*PI)-PI; }
vec4 bandsAt(float az){ float f=mod(az*D,360.)*${AZ_N / 360}.; int i=int(floor(f)); float u=fract(f);
  return mix(texelFetch(uHor,ivec2(i%${AZ_N},0),0),texelFetch(uHor,ivec2((i+1)%${AZ_N},0),0),u); }
float reachD(float el,float h){ float t=tan(el),k=1./(2.*ER); return (-t+sqrt(t*t+4.*k*max(h,50.)))/(2.*k); }
// 구름 한 층. 돌려주는 값: rgb=색, a=가리는 정도
vec4 layer(float el,float az,float h,float cov,vec3 light,float scale,vec2 stretch,float soft,float thick,float mu){
  if(cov<.01&&uSunCover<=0.) return vec4(0.);
  float d=reachD(max(el,-uDip*.98),max(h-uEye,300.));
  vec2 q=vec2(sin(az),cos(az))*d/scale; 
  float ca=cos(1.9),sa=sin(1.9); vec2 r=mat2(ca,sa,-sa,ca)*q*stretch+vec2(uSeed*.37,uSeed*.73)+uTime*uWind*vec2(.00011,.00004)*(9000./scale);
  float lod=max(0.,log2(d/scale*uFov/uRes.y/max(sin(max(el,.012)),.012)*512.*.35));
  vec2 dq=vec2(sin(uSunAz),cos(uSunAz)); dq=mat2(ca,sa,-sa,ca)*dq*stretch*.012;
  float n=textureLod(uNoise,r,min(lod,3.5)).r*.8+textureLod(uNoise,r*4.3+.31,min(lod+2.,5.)).r*.2;
  float n2=textureLod(uNoise,r+dq,min(lod+.5,4.)).r*.8+.1;
  // 해 둘레의 구름 양을 고른 예보 결과(보임·안 보임)에 맞춘다
  float nr=smoothstep(.9925,.9992,mu); cov=uSunCover<0.?mix(cov,cov*(1.+uSunCover),nr):mix(cov,max(cov,h>9001.?cov:.97),nr*uSunCover);
  float th=1.-cov*1.02;
  float w=soft*(.35+.65*min(1.,cov*3.))+.02;
  float a=smoothstep(th-w*.5,th+w,n);
  float far=smoothstep(3.2,6.5,lod); a=mix(a,cov,far);
  float depth=clamp((n-th)/w,0.,1.);
  float edge=clamp((n-n2)*3.2+.5,0.,1.);
  float silver=pow(max(mu,0.),24.)*2.2*(1.-depth*.8);
  vec3 amb=skyAt(.9,PI*.6)*1.1+skyAt(.12,1.2)*.35;
  amb*=uGloom;
  vec3 c=light*(mix(.05,.24,edge)*(1.-.55*depth*thick)+silver*.16+.035)+amb*(1.-.45*depth*thick);
  float hz=1.-exp(-d/(uVis*3200.+30000.));
  c=mix(c,skyAt(max(el,.004),wrapA(az-uSunAz)),hz*.72);
  return vec4(c,a*thick);
}
vec3 skyFull(float el,float az,float mu,out float pass){
  vec3 c=skyAt(el,wrapA(az-uSunAz)); pass=1.;
  vec4 h=layer(el,az,9000.,uCloud.z,uL2,46000.,vec2(.45,1.7),.75,.5,mu); c=mix(c,h.rgb,h.a); pass*=1.-h.a*.45;
  vec4 m=layer(el,az,4200.,uCloud.y,uL1,30000.,vec2(1.,1.25),.42,.88,mu); c=mix(c,m.rgb,m.a); pass*=1.-m.a;
  vec4 l=layer(el,az,1300.,uCloud.x,uL0,17000.,vec2(1.),.3,.97,mu); c=mix(c,l.rgb,l.a); pass*=1.-l.a;
  return c;
}
float hash(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
float cosAng(float el,float az){ return sin(el)*sin(uSunEl)+cos(el)*cos(uSunEl)*cos(az-uSunAz); }
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){
  vec2 q=(uv*2.-1.)*vec2(uRes.x/uRes.y,1.)*tan(uFov*.5);
  vec3 v=normalize(vec3(q.x,q.y,1.));
  float cp=cos(uPitch),sp=sin(uPitch); v=vec3(v.x,v.y*cp+v.z*sp,v.z*cp-v.y*sp);
  float el=asin(clamp(v.y,-1.,1.)), az=uYaw+atan(v.x,v.z), px=uFov/uRes.y;
  float mu=cosAng(el,az), ang=acos(clamp(mu,-1.,1.)), pass; vec3 c;
  vec4 b=bandsAt(az); vec3 hazeC=skyAt(.012,wrapA(az-uSunAz));
  // 나뭇결처럼 아주 작은 요철(가까운 산만)
  float rough=(textureLod(uNoise,vec2(az*7.,.2),0.).r-.5); b.x+=rough*.10*step(-50.,b.x); b.y+=(textureLod(uNoise,vec2(az*13.,.6),0.).r-.5)*.03*step(-50.,b.y);
  float e=el*D, dsea= el<-uDip ? (-tan(el)-sqrt(max(0.,tan(el)*tan(el)-2.*uEye*.87/ER)))/(.87/ER) : 1e9;
  // 200m 안쪽은 고도 자료로 알 수 없어, 해안선이 발밑으로 자연스럽게 휘어 들어오게 그린다
  float maz=az; if(dsea<200.){ vec2 w=vec2(sin(az),cos(az))*dsea+vec2(sin(uSunAz),cos(uSunAz))*(200.-dsea); maz=atan(w.x,w.y); }
  float mz=texture(uMask,vec2(mod(maz*D,360.)/360., clamp((log(max(dsea,200.)/200.)/log(450.)),0.,.999))).r;
  bool water= dsea<1e8 && mz>.5;
  int hit=-1; float cover=0.;
  vec4 mn=vec4(200.,1500.,5000.,15000.);
  for(int i=0;i<4;i++){ float k=smoothstep(-px*D*.7,px*D*.7,b[i]-e); if(k>0.&&hit<0){ if(dsea<mn[i]) break; if(water && dsea<mn[i]*(i==3?6.:3.2)) break; hit=i; cover=k; } }
  float surf=smoothstep(-uDip+px*.7,-uDip-px*.7,el);
  c=skyFull(max(el,-uDip),az,mu,pass);
  // 해
  float disc=smoothstep(.004654+px*.6,.004654-px*.6,ang), limb=sqrt(max(0.,1.-pow(ang/.004654,2.)));
  float horPass=pass;
  c=mix(c,mix(uSunCol/max(uSunCol.r,.02),vec3(1.,.74,.5),.62)*(.6+.4*limb)*mix(4.5,14.,smoothstep(0.,.12,uSunEl))*(.3+.7*smoothstep(0.,.05,uSunCol.r)),disc*pow(pass,1.3));
  c+=uSunCol*(1.5*exp(-ang*95.)+.22*exp(-ang*18.))*(.12+.88*pass);
  if(surf>0.){
    vec3 g;
    if(water){
      vec2 w=vec2(sin(az),cos(az))*dsea; float t=uTime*.35;
      float fade=exp(-dsea/2600.);
      vec2 n1=textureLod(uNoise,w/190.+t*vec2(.012,.007),clamp(log2(dsea*px*10./max(uEye/dsea,.004)/190.*.5),0.,6.)).gb-.5;
      vec2 n2=textureLod(uNoise,w/37.+t*vec2(-.02,.027),clamp(log2(dsea*px*10./max(uEye/dsea,.004)/37.*.5),0.,7.)).gb-.5;
      vec2 n=(n1*.9+n2*.7)*(.35+.65*fade)*(.5+uWind*.07);
      float graze=-el;
      float rel=abs(graze+n.y*.30)+.012+.05*(1.-fade)*min(1.,graze*30.), raz=az+n.x*.55;
      float p2; float mu2=cosAng(rel,raz); vec3 r=skyFull(rel,raz,mu2,p2);
      float F=.02+.98*pow(1.-clamp(sin(graze)+.10+.12*fade,0.,1.),5.);
      vec3 deep=skyAt(.7,PI*.5)*vec3(.10,.22,.27);
      g=mix(deep,r,F);
      // 해가 만드는 빛기둥
      float da=wrapA(az-uSunAz), up=max(uSunEl,0.);
      float wid=.012+graze*.55+.05*up;
      float gl=exp(-da*da/(wid*wid))*exp(-pow((graze-up*.9)/(.09+up*.8),2.));
      float sp2=pow(clamp(.5+n1.x*1.1+n2.y*1.5,0.,1.),mix(2.,7.,fade));
      float sunPass; skyFull(max(uSunEl,.003),uSunAz,1.,sunPass);
      g+=uSunCol*gl*sp2*3.2*pow(sunPass,1.2)*smoothstep(-.006,.004,uSunEl+uDip);
      g=mix(g,hazeC,1.-exp(-dsea/(uVis*900.+6000.)));
    } else {
      vec3 li=uL0*max(uSunEl,0.)*.5+skyAt(.9,2.)*1.5;
      g=li*vec3(.16,.15,.12)*(.75+.5*textureLod(uNoise,vec2(sin(az),cos(az))*min(dsea,3e4)/900.,2.).r);
      g=mix(g,hazeC,1.-exp(-min(dsea,1e5)/(uVis*900.+4000.)));
    }
    c=mix(c,g,surf);
  }
  if(hit>=0){
    float dist= hit==0?700.: hit==1?2800.: hit==2?9000.:36000.;
    float hz=1.-exp(-dist/(uVis*1100.+4000.));
    vec3 li=uSunCol*.22*max(sin(uSunEl),0.)*max(0.,.3-.7*cos(az-uSunAz))+skyAt(.9,2.)*1.6;
    float tx=textureLod(uNoise,vec2(az*(hit==0?9.:22.),e*(hit==0?.35:.8)),hit==0?1.:2.).r;
    vec3 g=li*mix(vec3(.10,.12,.085),vec3(.16,.17,.13),tx);
    float dep=clamp((b[hit]-e)/(hit==3?1.2:3.),0.,1.);
    g=mix(g,hazeC,clamp(hz+dep*.10*(hit>0?1.:0.),0.,.93));
    c=mix(c,g,cover);
    c+=uSunCol*(.10*exp(-ang*20.))*horPass*cover*smoothstep(-.01,.01,uSunEl);
  }
  // 실제 건물 윤곽: 먼 것부터
  vec4 tw=texelFetch(uTown,ivec2(int(floor(mod(az*D,360.)*${SKY_N / 360}.)),0),0);
  for(int i=1;i>=0;i--){ float top=i==0?tw.x:tw.z, td=i==0?tw.y:tw.w; if(top<-50.) continue;
    float foot=-uEye/td*D-.05; if(b.x>foot && td>1400.) foot=max(foot,b.x); if(b.y>foot && td>4500.) foot=max(foot,b.y);
    float k=smoothstep(-px*D*.6,px*D*.6,top-e)*smoothstep(-px*D*.6,px*D*.6,e-foot);
    if(uEye>30.) k*=.75*smoothstep(foot,mix(foot,top,.8),e); // 높은 곳에서는 밑단이 도시 안개에 묻힌다
    if(k<=0.) continue;
    vec3 li=uSunCol*.10*max(0.,.2-.8*cos(az-uSunAz))+skyAt(.9,2.)*1.5;
    vec3 g=li*(.16+.05*hash(vec2(floor(td/10.),3.)));
    g=mix(g,hazeC,1.-exp(-td/(uVis*900.+4000.)));
    c=mix(c,g,k); }
  float bi=mod(az*D,360.)*${SKY_N / 360}.;
  vec4 b0=texelFetch(uTown,ivec2(int(bi),1),0);
  if(b0.x>-50.){ vec4 b1=texelFetch(uTown,ivec2((int(bi)+1)%${SKY_N},1),0); if(b1.x<-50.) b1=b0; vec4 bb=mix(b0,b1,fract(bi));
    float w=max(px*D*.7,.012);
    float k=smoothstep(-w,w,bb.x-e)*smoothstep(-w,w,e-bb.y);
    if(b0.z>-50.&&b1.z>-50.){ k=max(k,.9*(1.-smoothstep(w*.6,w*1.6,abs(e-bb.z))));
      if(e<bb.z&&e>bb.x) k=max(k,.28*(1.-smoothstep(.12,.3,abs(fract(bi*.5)-.5)))); }
    c=mix(c,skyAt(.9,2.)*.22,k); }
  c=mix(c,vec3(dot(c,vec3(.3,.55,.15)))*vec3(.80,.90,1.04)*.62,uGrey);
  c=aces(c*uExp); c=pow(c,vec3(1./2.2));
  c+=(hash(gl_FragCoord.xy+fract(uTime))-.5)/170.;
  o=vec4(c,1.);
}`;

const rad = Math.PI / 180;

// 되풀이해도 이음새가 없는 잡음. R=구름(히스토그램 평활화), G·B=물결 기울기
function noiseTexture(n = 512) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const fbm = (base, oct, gain) => {
    const out = new Float32Array(n * n);
    let amp = 1;
    for (let o = 0; o < oct; o++) {
      const c = base << o;
      const g = Float32Array.from({ length: c * c }, rnd);
      for (let y = 0; y < n; y++) {
        const fy = (y / n) * c, y0 = fy | 0, v = fy - y0, sv = v * v * v * (v * (v * 6 - 15) + 10);
        for (let x = 0; x < n; x++) {
          const fx = (x / n) * c, x0 = fx | 0, u = fx - x0, su = u * u * u * (u * (u * 6 - 15) + 10);
          const x1 = (x0 + 1) % c, y1 = (y0 + 1) % c;
          const a = g[y0 * c + x0], b = g[y0 * c + x1], d = g[y1 * c + x0], e = g[y1 * c + x1];
          out[y * n + x] += amp * ((a + (b - a) * su) * (1 - sv) + (d + (e - d) * su) * sv);
        }
      }
      amp *= gain;
    }
    return out;
  };
  const cloud = fbm(5, 6, 0.55);
  // 평활화: "구름 30%"를 넣으면 실제 하늘의 약 30%가 덮이도록 한다
  const order = Uint32Array.from(cloud, (_, i) => i).sort((a, b) => cloud[a] - cloud[b]);
  const eq = new Uint8Array(n * n);
  order.forEach((k, i) => (eq[k] = (i / (n * n)) * 256));
  const w = fbm(16, 4, 0.6);
  const px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const gx = w[y * n + ((x + 2) % n)] - w[i], gy = w[((y + 2) % n) * n + x] - w[i];
      px[i * 4] = eq[i];
      px[i * 4 + 1] = Math.max(0, Math.min(255, 128 + gx * 420));
      px[i * 4 + 2] = Math.max(0, Math.min(255, 128 + gy * 420));
      px[i * 4 + 3] = 255;
    }
  return px;
}

// JS판 투과율: 높이 h(km)에서 고도 el(°)의 햇빛이 얼마나, 어떤 색으로 남는지
function sunlight(h, elDeg, mie) {
  const RG = 6371, RT = 6471;
  const s = Math.sin(elDeg * rad), c = Math.cos(elDeg * rad);
  const y0 = RG + h;
  const L = -y0 * s + Math.sqrt((y0 * s) ** 2 + RT * RT - y0 * y0);
  const low = s < 0 ? y0 * c - RG : h;
  const q = [0, 0, 0];
  const N = 48;
  let prev = 0;
  for (let i = 0; i < N; i++) {
    const t1 = L * ((i + 1) / N) ** 1.6, t = (prev + t1) / 2, ds = t1 - prev;
    prev = t1;
    const a = Math.max(0, Math.hypot(t * c, y0 + t * s) - RG);
    q[0] += Math.exp(-a / 8) * ds;
    q[1] += Math.exp(-a / 1.2) * ds;
    q[2] += Math.max(0, 1 - Math.abs(a - 25) / 15) * ds;
  }
  const k = Math.min(1, Math.max(0, (low + 5) / 5));
  return [5.8e-3, 13.56e-3, 33.1e-3].map((r, i) => Math.exp(-(r * q[0] + mie * 1.1 * q[1] + [0.65e-3, 1.88e-3, 0.085e-3][i] * q[2])) * k * k);
}

export class Scene {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('webgl2');
    this.gl = gl;
    this.half = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    this.view = { yaw: 118, pitch: 6, fov: 46 };
    this.state = { sunAz: 118, sunEl: 1, cloud: [0.1, 0.2, 0.2], cover: 0, grey: 0, vis: 30, wind: 4, seed: 1 };
    this.scale = 1;
    this.sky = this.#program(SKY_FS);
    this.main = this.#program(FS);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.noise = this.#tex(512, 512, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, noiseTexture(), gl.LINEAR_MIPMAP_LINEAR, gl.REPEAT);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.lut = this.#tex(192, 128, this.half ? gl.RGBA16F : gl.RGBA8, gl.RGBA, this.half ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null, gl.LINEAR, gl.CLAMP_TO_EDGE);
    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.lut, 0);
    this.t0 = performance.now();
  }
  #program(fs) {
    const gl = this.gl;
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, 'p');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const a = gl.getActiveUniform(p, i);
      u[a.name] = gl.getUniformLocation(p, a.name);
    }
    return { p, u };
  }
  #tex(w, h, inner, fmt, type, data, filter, wrap) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, fmt, type, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter === gl.NEAREST ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap === gl.REPEAT ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    return t;
  }
  setHorizon(h, town) {
    const gl = this.gl;
    if (this.town) gl.deleteTexture(this.town);
    this.town = this.#tex(SKY_N, 2, gl.RGBA32F, gl.RGBA, gl.FLOAT, unpackSkyline(town), gl.NEAREST, gl.REPEAT);
    const d = new Float32Array(AZ_N * 4);
    for (let i = 0; i < AZ_N; i++) for (let b = 0; b < 4; b++) d[i * 4 + b] = h.bands[b][i];
    const m = new Uint8Array(MASK_AZ * MASK_D);
    for (let a = 0; a < MASK_AZ; a++) for (let k = 0; k < MASK_D; k++) m[k * MASK_AZ + a] = h.water[a * MASK_D + k] * 255;
    if (this.hor) { gl.deleteTexture(this.hor); gl.deleteTexture(this.mask); }
    this.hor = this.#tex(AZ_N, 1, gl.RGBA32F, gl.RGBA, gl.FLOAT, d, gl.NEAREST, gl.REPEAT);
    this.mask = this.#tex(MASK_AZ, MASK_D, gl.R8, gl.RED, gl.UNSIGNED_BYTE, m, gl.LINEAR, gl.CLAMP_TO_EDGE);
    this.eye = h.eye;
  }
  render(w, h) {
    const gl = this.gl;
    const s = this.state;
    if (!this.hor) return;
    if (!w) {
      const r = Math.min(devicePixelRatio || 1, 2) * this.scale;
      w = Math.max(2, Math.round(this.canvas.clientWidth * r));
      h = Math.max(2, Math.round(this.canvas.clientHeight * r));
    }
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    const mie = Math.min(0.03, 0.0035 + 0.09 / Math.max(4, s.vis));
    gl.useProgram(this.sky.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, 192, 128);
    gl.uniform1f(this.sky.u.uSunEl, s.sunEl * rad);
    gl.uniform1f(this.sky.u.uEyeKm, this.eye / 1000);
    gl.uniform1f(this.sky.u.uMie, mie);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.main.p);
    const u = this.main.u;
    [this.lut, this.hor, this.noise, this.mask, this.town].forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
    gl.uniform1i(u.uSky, 0); gl.uniform1i(u.uHor, 1); gl.uniform1i(u.uNoise, 2); gl.uniform1i(u.uMask, 3); gl.uniform1i(u.uTown, 4);
    gl.activeTexture(gl.TEXTURE0);
    const f = (k, v) => gl.uniform1f(u[k], v);
    gl.uniform2f(u.uRes, w, h);
    f('uYaw', this.view.yaw * rad); f('uPitch', this.view.pitch * rad); f('uFov', this.view.fov * rad);
    f('uSunAz', s.sunAz * rad); f('uSunEl', s.sunEl * rad);
    f('uEye', this.eye); f('uDip', Math.sqrt((2 * this.eye * 0.87) / 6371000));
    f('uTime', (performance.now() - this.t0) / 1000); f('uVis', s.vis); f('uSeed', s.seed); f('uWind', s.wind);
    gl.uniform3fv(u.uCloud, s.cloud); f('uSunCover', s.cover); f('uGrey', s.grey);
    gl.uniform3fv(u.uSunCol, sunlight(this.eye / 1000, s.sunEl, mie));
    // 위층 구름이 많으면 아래층 구름은 햇빛을 덜 받는다
    const [cl, cm, ch] = s.cloud;
    const dim = (a, k) => a.map((x) => x * k);
    const k1 = 1 - 0.25 * ch, k0 = k1 * (1 - 0.8 * cm);
    f('uGloom', 1 - 0.45 * Math.min(1, cl * 0.6 + cm * 0.6));
    gl.uniform3fv(u.uL0, dim(sunlight(1.3, s.sunEl, mie), k0 * (1 - 0.5 * cl))); gl.uniform3fv(u.uL1, dim(sunlight(4.2, s.sunEl, mie), k1 * (1 - 0.45 * cm))); gl.uniform3fv(u.uL2, sunlight(9, s.sunEl, mie));
    // 눈의 적응: 어두울수록 밝게
    const e = s.sunEl;
    f('uExp', Math.exp(e < 0 ? 2.0 - 0.42 * e : 0.95 + 1.05 * Math.exp(-e / 4)));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  start(before) {
    let slow = 0, last = 0;
    const loop = (t) => {
      this.raf = requestAnimationFrame(loop);
      if (document.hidden) return;
      before?.(t);
      this.render();
      // 느린 기기에서는 해상도를 낮춘다
      const dt = t - last; last = t;
      if (dt < 500) slow = slow * 0.95 + dt * 0.05;
      if (slow > 40 && this.scale > 0.45) { this.scale *= 0.8; slow = 16; }
    };
    this.raf = requestAnimationFrame(loop);
  }
  stop() { cancelAnimationFrame(this.raf); }
}
