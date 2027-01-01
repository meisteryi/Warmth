/** WebGL2 셰이더 — snowman.ts 의 음영 공식을 그대로 옮긴 실시간용 버전 */

const COMMON = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
out vec4 outColor;
float hash2(int x, int y, uint seed){
  uint h = uint(x)*374761393u ^ uint(y)*668265263u ^ seed*1274126177u;
  h = (h ^ (h>>13))*1103515245u;
  h = (h ^ (h>>16))*2246822519u;
  return float(h ^ (h>>14))/4294967296.0;
}
float noise2(vec2 p, uint s){
  vec2 f = floor(p); ivec2 i = ivec2(f); vec2 t = p-f;
  vec2 u = t*t*t*(t*(t*6.0-15.0)+10.0);
  float a=hash2(i.x,i.y,s), b=hash2(i.x+1,i.y,s), c=hash2(i.x,i.y+1,s), d=hash2(i.x+1,i.y+1,s);
  return a+(b-a)*u.x+(c-a)*u.y+(a-b-c+d)*u.x*u.y;
}
float noise3(vec3 p, uint s){
  float zf=floor(p.z), t=p.z-zf; int zi=int(zf);
  float w=t*t*t*(t*(t*6.0-15.0)+10.0);
  float a=noise2(p.xy, s+uint(zi*1013));
  return a+(noise2(p.xy, s+uint((zi+1)*1013))-a)*w;
}
vec3 snowRamp(float t){
  vec3 c=mix(vec3(190,206,220),vec3(213,225,235),clamp(t/0.28,0.,1.));
  c=mix(c,vec3(232,239,246),clamp((t-0.28)/0.22,0.,1.));
  c=mix(c,vec3(246,250,253),clamp((t-0.5)/0.2,0.,1.));
  return mix(c,vec3(255),clamp((t-0.7)/0.16,0.,1.));
}
`;

export const VERT = `#version 300 es
void main(){ vec2 p=vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position=vec4(p*2.0-1.0,0,1); }`;

export const FIG_FRAG = `${COMMON}
uniform ivec2 uSize;
uniform float uS, uH;
uniform int uCount;
// A: x, 단위, lean, seed / B: tilt, turn, melt, squash / C: 몸통, 머리, 머리 얹힘, 깜빡임
// D: 눈, 코, 목도리, 단추 / E: 왼팔, 오른팔, 왼팔 들기, 오른팔 들기 / F: 목도리 흔들림, 머리 위 눈, 머리 굴리는 쪽, 끄덕임
uniform vec4 A[2],B[2],C[2],D[2],E[2],F[2];
uniform vec4 uHeart;
int hitMat; float hitAux; int hitMan;
float smin(float a,float b,float k){ float h=clamp(.5+.5*(b-a)/k,0.,1.); return mix(b,a,h)-k*h*(1.-h); }
float capsule(vec3 p,vec3 a,vec3 b,float r0,float r1){ vec3 ba=b-a,q=p-a; float h=clamp(dot(q,ba)/dot(ba,ba),0.,1.); return length(q-ba*h)-(r0+(r1-r0)*h); }
vec3 about(vec3 v,vec3 o,float a){ float c=cos(a),s=sin(a); vec2 d=v.xy-o.xy; return vec3(o.x+d.x*c-d.y*s,o.y+d.x*s+d.y*c,v.z); }
float man(int i, vec3 p){
  uint sd=uint(A[i].w);
  float m=B[i].z, sqz=B[i].w;
  p.y*=1.+.13*sqz; p.xz*=1.-.05*sqz;
  float x=p.x,y=p.y,z=p.z;
  float bs=C[i].x, sq=1.-.3*m, bw=.68*(1.+.1*m)*bs, bodyY=.58*sq*bs;
  float d=(length(vec3(x*.98,(y-bodyY)/(.93*sq),z))-bw)*.82;
  float hs=C[i].y*(1.-smoothstep(.86,1.,m));
  float hr=.5*(1.-.24*m)*hs;
  float headY=bodyY+.84*(1.-.42*m);
  float neck=headY-.4*(1.-.24*m);
  vec3 h=vec3(9);
  hitMat=0; hitAux=0.;
  if(hs>.01){
    float a=C[i].z, ae=a*a*(3.-2.*a);
    vec3 hc=mix(vec3(F[i].z*1.02,hr*.96,.25),vec3(0,headY,0),vec3(ae,1.-(1.-a)*(1.-a),ae));
    hc.y+=sin(3.14159*a)*.16;
    vec3 t=p-hc; t.y+=hr*.8;
    float an=B[i].x*ae-(1.-ae)*F[i].z*1.4*(1.-a), ct=cos(an), st=sin(an);
    h=vec3(t.x*ct-t.y*st, t.x*st+t.y*ct-hr*.8, t.z);
    float nd=F[i].w, cn=cos(nd), sn=sin(nd);
    h=vec3(h.x,h.y*cn+h.z*sn,h.z*cn-h.y*sn);
    float c2=cos(B[i].y), s2=sin(B[i].y);
    h=vec3(h.x*c2-h.z*s2,h.y,h.x*s2+h.z*c2);
    float hd=(length(h*vec3(.97,1.03,1.))-hr)*.95;
    d=smin(d,hd,.05+.07*m);
    if(F[i].y>.01){
      vec3 q=h-vec3(.06,hr*.9,.02);
      float ps=(length(q*vec3(1.,1.75,1.))-.33*F[i].y)*.55;
      d=smin(d,ps,.07);
    }
  }
  if(d>.5) return d-.04;
  d+=(noise3(p*2.6,sd)-.5)*.075;
  float feat=1.-smoothstep(.82,1.,m);
  float zc=hr*.8;
  hitAux=max(smoothstep(.17,.03,length(vec3(h.x-.3,h.y+.13,(h.z-zc)*.5))),smoothstep(.17,.03,length(vec3(h.x+.3,h.y+.13,(h.z-zc)*.5))))*(1.-m)*D[i].x;
  if(feat<=0.) return d;
  float sf=D[i].z;
  if(sf>.01){
    float sy=neck+.05-y-abs(x)*.02;
    float ringR=.4+.13*m;
    float ang=atan(x,z);
    float q=length(vec2(x,z))-ringR;
    float tube=.145*feat*smoothstep(0.,1.,clamp(sf*2.2-abs(ang+.35)/3.1416*1.2,0.,1.));
    float knit=sin(ang*26.+sin(sy*34.)*1.4)*.012;
    float sc=sqrt(q*q*.8+sy*sy*1.25)-tube;
    if(tube<.004) sc=max(sc,.02);
    float tl=smoothstep(.45,1.,sf), sw=F[i].x;
    if(tl>.01){
      float L0=neck-.02;
      vec3 e0=vec3(-.2,L0,.5+.12*m), e1=vec3(-.3+sw*.3,L0-.46*sq*tl+abs(sw)*.07,.66+.1*m+abs(sw)*.05);
      vec3 md=mix(e0,e1,.5)-vec3(sw*.07,0,0);
      vec3 pz=vec3(x,y,z*.9);
      float tail=min(capsule(pz,e0,md,.1*feat,.112*feat),capsule(pz,md,e1,.112*feat,.125*feat));
      sc=smin(sc,max(tail,e1.y-.04-y),.05);
    }
    sc+=knit+sin(y*62.)*.006;
    if(sc*.85<d){ d=sc*.85; hitMat=1; hitAux=.5+knit*30.+sin(y*62.)*.2; }
  }
  if(D[i].x>.01){
    float er=.074*feat*D[i].x, ez=sqrt(max(0.,hr*hr-.0388))-.005;
    float bk=1.-.84*C[i].w, by=h.y-.06+C[i].w*.05;
    float ex=min(abs(h.x-.18),abs(h.x+.18));
    float ey=by+C[i].w*(ex*ex*7.-.02);
    float e=(length(vec3(ex,ey/bk,h.z-ez))-er)*mix(1.,bk*1.4,C[i].w);
    if(e<d){ d=e; hitMat=2; }
  }
  if(D[i].y>.01){
    float s=D[i].y;
    float n=capsule(h,vec3(0,-.05,hr-.06),vec3(.07*s,-.05-.07*s,hr-.06+.33*s),.082*feat*s,.022*s)*.9;
    if(n<d){ d=n; hitMat=3; }
  }
  if(D[i].w>.01){
    float bz=bw*.985;
    float b=min(length(vec3(x-.1,y-bodyY-.03,z-bz+.01)),length(vec3(x-.09,y-bodyY+.24*sq,z-bz+.06)))-.05*feat*D[i].w;
    if(b<d){ d=b; hitMat=2; }
  }
  float ay=bodyY+.2*sq, drop=.35*m;
  for(int k=0;k<2;k++){
    float s=k==0?-1.:1., g=k==0?E[i].x:E[i].y, up=k==0?E[i].z:E[i].w;
    if(g<.02) continue;
    vec3 o=vec3(s*.5,ay,.12);
    vec3 e1=about(mix(o,vec3(s*1.02,ay+.3-drop,.22),g),o,s*up);
    vec3 t0=about(mix(o,vec3(s*.86,ay+.2-drop*.7,.19),g),o,s*up), t1=about(mix(o,vec3(s*.92,ay+.42-drop,.22),g),o,s*up);
    float ar=min(capsule(p,o,e1,.035,.026),capsule(p,t0,t1,.025*g,.018*g))+(1.-feat)*.05;
    if(ar<d){ d=ar; hitMat=4; }
  }
  return d;
}
float map(vec3 P){
  float best=1e9; int bm=0,bw=0; float ba=0.;
  for(int i=0;i<uCount;i++){
    if(C[i].x<=.01) continue;
    float u=A[i].y;
    vec3 l=vec3((P.x-A[i].x)/u,P.y/u,P.z/u);
    l.x-=l.y*tan(A[i].z);
    float far=length(l-vec3(0,.9,0))-1.5;
    if(far>.35){ best=min(best,(far+.05)*u); continue; }
    hitAux=0.;
    float d=man(i,l)*u*(A[i].z!=0.?.95:1.);
    if(d<best){ best=d; bm=hitMat; ba=hitAux; bw=i; }
    float bs=C[i].x;
    float g=(length(vec3(l.x*.95,(l.y+.02)*4.2,l.z))-.74*bs-(noise3(vec3(l.x*3.1,0,l.z*3.1),77u)-.5)*.3*bs)*.22*u;
    float nd=bm==0?smin(best,g,.14*u*bs+.001):min(best,g);
    if(g<best){ bm=0; ba=0.; }
    best=nd;
  }
  if(uHeart.z>.05){
    float q=uHeart.z*.5;
    vec3 h=vec3(abs(P.x-uHeart.x),P.y-uHeart.y,P.z-9.)/q;
    h.z*=1.25;
    float d=capsule(h,vec3(0,-.62,0),vec3(.42,.32,0),.16,.52)*q*.8;
    if(d<best){ best=d; bm=5; ba=0.; }
  }
  hitMat=bm; hitAux=ba; hitMan=bw;
  return best;
}
void main(){
  outColor=vec4(0);
  ivec2 q=ivec2(int(gl_FragCoord.x), uSize.y-1-int(gl_FragCoord.y));
  float X=(float(q.x)+.5)/uS, V=uH-(float(q.y)+.5)/uS-5.;
  float cp=cos(.16), sp=sin(.16);
  vec3 ro=vec3(X,V*cp+40.*sp,-V*sp+40.*cp), rd=vec3(0,-sp,-cp);
  vec3 L=vec3(-.42,.72,.55), p=vec3(0), n=vec3(0);
  float t=14., lam=0., sh=1., s=.8, ao=0., aux=0.;
  int mat=0, who=0, phase=0;
  // map() 을 셰이더 전체에서 한 번만 호출한다 (여러 번 펼쳐지면 Windows D3D 컴파일이 10초 이상 걸린다)
  // 0: 전진 · 1~6: 법선 · 7: 음영 · 8: 그림자
  for(int k=0;k<96;k++){
    vec3 q3;
    if(phase==0) q3=ro+rd*t;
    else if(phase<7){
      int ax=(phase-1)/2; float sg=(phase&1)==1?.16:-.16;
      q3=p+vec3(ax==0?sg:0.,ax==1?sg:0.,ax==2?sg:0.);
    }
    else if(phase==7) q3=p+n*2.;
    else q3=p+L*s;
    float d=map(q3);
    if(phase==0){
      if(d<.035){ p=q3; mat=hitMat; who=hitMan; aux=hitAux; phase=1; }
      else { t+=max(d*.92,.02); if(t>62.||k>=64) break; }
    } else if(phase<7){
      int ax=(phase-1)/2; float v=(phase&1)==1?d:-d;
      n+=vec3(ax==0?v:0.,ax==1?v:0.,ax==2?v:0.);
      if(phase==6){
        if(mat==0){ n.x+=(noise3(p/1.1,5u)-.5)*.13; n.y+=(noise3(p/1.1,6u)-.5)*.13; }
        n=normalize(n); lam=max(0.,dot(n,L));
      }
      phase++;
    } else if(phase==7){ ao=clamp(.35+.65*d/2.,0.,1.); phase=8; }
    else {
      sh=min(sh,5.*d/s);
      if(sh<.02) break;
      s+=max(.6,d);
      if(s>=14.) break;
    }
  }
  if(phase==0) return;
  sh=clamp(sh,0.,1.);
  float sky=.5+.5*n.y;
  vec3 c;
  if(mat==0){
    float g=hash2(q.x>>1,q.y>>1,9u)-.5;
    c=snowRamp(.17+.52*lam*(.35+.65*sh)+.26*sky*ao+.12*ao+g*.05);
    c+=(vec3(240,158,152)-c)*aux*.42;
  } else {
    float light=.34+.3*sky*ao+.72*lam*(.3+.7*sh);
    vec3 b;
    if(mat==1) b=(who==0?vec3(122,28,42):vec3(122,118,78))*(.78+.4*clamp(aux,0.,1.));
    else if(mat==2) b=vec3(46,40,42);
    else if(mat==3) b=vec3(226,122,52);
    else if(mat==5) b=vec3(132,28,44);
    else b=vec3(104,78,58);
    c=b*light;
    float hl=max(0.,dot(n,vec3(-.24,.5,.83)));
    if(mat==2) c+=pow(hl,30.)*150.;
    if(mat==5) c+=pow(hl,14.)*46.;
  }
  outColor=vec4(clamp(c/255.,0.,1.),1);
}`;
