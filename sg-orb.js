/* 🔮 AI ball — आवाज़ के साथ हिलने वाली animation (WebGL). sgOrb(button, () => ({mode, level})) */
(() => {
  'use strict';
  /* mode: [रंग 1, रंग 2, रंग 3, चाल, लहरें] */
  const LOOK = {
    idle:   [[.38, .14, .88], [.12, .36, .96], [.10, .82, .94], .55, .25],
    link:   [[.55, .10, .80], [.95, .35, .55], [1, .75, .25], 1.9, 0],
    listen: [[.02, .42, .55], [.03, .68, .62], [.35, 1, .72], .9, 1],
    think:  [[.45, .12, .85], [.85, .25, .75], [1, .72, .30], 2.3, 0],
    work:   [[.06, .22, .80], [.10, .52, 1], [.45, .95, 1], 2, .5],
    speak:  [[.72, .10, .62], [.98, .42, .22], [1, .84, .32], 1.2, .55],
    wait:   [[.02, .45, .22], [.10, .74, .36], [.62, 1, .55], .9, 1],
    err:    [[.60, .05, .12], [.92, .20, .18], [1, .55, .30], .5, 0]
  };
  LOOK.tap = LOOK.wait;
  const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  const FRAG = `precision highp float;uniform vec2 r;uniform float t,l,w;uniform vec3 a,b,c;
float n(vec3 p){for(int i=0;i<4;i++){float k=float(i);p+=.55*sin(p.yzx*1.9+vec3(t*.7+k,t*.5-k*1.3,t*.6+k*.7));}return .5+.5*sin(p.x+p.y*.8+p.z);}
void main(){vec2 u=(gl_FragCoord.xy*2.-r)/min(r.x,r.y);float d=length(u),g=atan(u.y,u.x);
float R=.6+.07*l+(.010+.045*l)*sin(g*3.+t*2.1)+(.006+.03*l)*sin(g*5.-t*2.7);
float z=sqrt(max(0.,1.-d*d/(R*R)));vec3 q=vec3(u/R,z),p=q*1.25;float o=t*.35;p.xz*=mat2(cos(o),-sin(o),sin(o),cos(o));
float x=n(p),y=n(p.zxy*1.3+4.);vec3 k=mix(a,b,smoothstep(.15,.85,x));k=mix(k,c,smoothstep(.45,1.,y)*.85);
k*=.62+.55*z;k+=pow(1.-z,3.)*mix(c,vec3(1.),.45)*.8;k+=pow(max(0.,dot(q,normalize(vec3(-.45,.6,.66)))),26.)*.55;k+=c*smoothstep(.72,.98,x*y*1.5)*(.35+l);
float m=smoothstep(R+.012,R-.012,d),h=exp(-max(0.,d-R)*(7.-2.5*l))*(.42+.5*l)*(1.-m)*smoothstep(1.,.72,d);
float s=fract(t*.45),e=R+.02+s*(1.-R),v=w*(1.-s)*(1.-s)*.6*smoothstep(.024,0.,abs(d-e))*(1.-m);
gl_FragColor=vec4(clamp(k,0.,1.)*m+mix(b,c,.5)*h+c*v,clamp(m+h+v,0.,1.));}`;
  const still = window.matchMedia?.('(prefers-reduced-motion:reduce)').matches;

  window.sgOrb = (host, read) => {
    const canvas = document.createElement('canvas'); canvas.setAttribute('aria-hidden', 'true');
    const gl = window.WebGLRenderingContext && canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
    if (!gl) { host.classList.add('no-gl'); return; }
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh); gl.attachShader(prog, sh);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { host.classList.add('no-gl'); return; }
    gl.useProgram(prog); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = Object.fromEntries(['r', 't', 'l', 'w', 'a', 'b', 'c'].map(k => [k, gl.getUniformLocation(prog, k)]));
    host.prepend(canvas);
    let dead = false, last = 0, T = Math.random() * 20, lv = 0; const cur = LOOK.idle.map(v => Array.isArray(v) ? v.slice() : v);
    canvas.addEventListener('webglcontextlost', () => { dead = true; canvas.remove(); host.classList.add('no-gl'); });
    const frame = now => {
      if (dead) return;
      requestAnimationFrame(frame);
      const { mode, level } = read(), gap = still ? 120 : mode === 'idle' ? 32 : 15;
      if (now - last < gap || !host.isConnected || !host.clientWidth) return;
      const dt = Math.min(.1, (now - last) / 1000); last = now;
      const to = LOOK[mode] || LOOK.idle, f = 1 - Math.exp(-dt * 5);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) cur[i][j] += (to[i][j] - cur[i][j]) * f;
      cur[3] += (to[3] - cur[3]) * f; cur[4] += (to[4] - cur[4]) * f;
      lv += (Math.min(1, level) - lv) * (1 - Math.exp(-dt * (level > lv ? 22 : 7)));
      T += dt * cur[3] * (still ? .2 : 1);
      const px = Math.round(canvas.clientWidth * Math.min(2, devicePixelRatio || 1));
      if (canvas.width !== px) { canvas.width = canvas.height = px; gl.viewport(0, 0, px, px); }
      gl.uniform2f(U.r, px, px); gl.uniform1f(U.t, T); gl.uniform1f(U.l, lv); gl.uniform1f(U.w, still ? 0 : cur[4]);
      gl.uniform3fv(U.a, cur[0]); gl.uniform3fv(U.b, cur[1]); gl.uniform3fv(U.c, cur[2]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    requestAnimationFrame(frame);
  };
})();
