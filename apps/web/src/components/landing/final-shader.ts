// The smoke shader behind the final CTA: raw WebGL, no library. Loaded only through import() from
// final-fx.tsx after the page's load and an idle moment, and never in lite mode. Returns null when
// WebGL (or the program) is unavailable, so the caller can fall back to the CSS gradient.

const VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FS =
  'precision mediump float;uniform vec2 r;uniform float t;uniform vec2 m;' +
  'float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}' +
  'float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}' +
  'float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return v;}' +
  'void main(){vec2 uv=gl_FragCoord.xy/r.y;vec2 p=uv*1.5;float tt=t*.05;' +
  'vec2 q=vec2(fbm(p+tt),fbm(p+vec2(5.2,1.3)-tt));' +
  'vec2 w=vec2(fbm(p+3.*q+vec2(1.7,9.2)+tt*1.6+m*.35),fbm(p+3.*q+vec2(8.3,2.8)-tt));' +
  'float f=fbm(p+3.2*w);' +
  'vec3 c=mix(vec3(.043),vec3(.478,.196,.976),smoothstep(.38,.78,f));' +
  'c=mix(c,vec3(.71,.55,1.),smoothstep(.74,.98,f)*.75);' +
  'float d=length((gl_FragCoord.xy-r*.5)/r.y);c*=mix(.42,1.,smoothstep(.05,.62,d));' +
  'gl_FragColor=vec4(c,1.);}';

/**
 * Starts the shader on a canvas of its own, put inside `box` (an empty element that fills the
 * section `host`). It follows the pointer over `host`, draws only while `host` is on screen, and
 * with `reduced` motion draws one still frame. Returns the cleanup, which takes the canvas away
 * again, or null when WebGL cannot run. The canvas is never React's: Next keeps the page hidden in
 * React's Activity, so this runs again on the way back, and a canvas whose context was given
 * back cannot draw again.
 */
export function mountFinalShader(
  host: HTMLElement,
  box: HTMLElement,
  reduced: boolean,
): (() => void) | null {
  const canvas = document.createElement('canvas');
  canvas.style.display = 'block';
  canvas.style.width = canvas.style.height = '100%';
  box.appendChild(canvas);
  const gl = canvas.getContext('webgl', {
    antialias: false,
    premultipliedAlpha: false,
  });
  if (!gl) {
    canvas.remove();
    return null;
  }

  const program = gl.createProgram();
  const shaders: WebGLShader[] = [];
  const buffer = gl.createBuffer();
  const free = () => {
    shaders.forEach((s) => gl.deleteShader(s));
    if (program) gl.deleteProgram(program);
    if (buffer) gl.deleteBuffer(buffer);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    canvas.remove();
  };
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type);
    if (!s) return false;
    shaders.push(s);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) return false;
    gl.attachShader(program, s);
    return true;
  };
  if (
    !program ||
    !compile(gl.VERTEX_SHADER, VS) ||
    !compile(gl.FRAGMENT_SHADER, FS)
  ) {
    free();
    return null;
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    free();
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  const loc = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const uR = gl.getUniformLocation(program, 'r');
  const uT = gl.getUniformLocation(program, 't');
  const uM = gl.getUniformLocation(program, 'm');

  let mx = 0;
  let my = 0;
  let tmx = 0;
  let tmy = 0;
  let live = false;
  let raf = 0;
  const t0 = performance.now();

  const onMove = (e: PointerEvent) => {
    const r = host.getBoundingClientRect();
    tmx = (e.clientX - r.left) / r.width - 0.5;
    tmy = (e.clientY - r.top) / r.height - 0.5;
  };
  const size = () => {
    const r = canvas.getBoundingClientRect();
    const d = Math.min(window.devicePixelRatio || 1, 1.5) * 0.6;
    canvas.width = Math.max(1, Math.round(r.width * d));
    canvas.height = Math.max(1, Math.round(r.height * d));
    gl.viewport(0, 0, canvas.width, canvas.height);
  };
  const draw = (now: number) => {
    mx += (tmx - mx) * 0.05;
    my += (tmy - my) * 0.05;
    gl.uniform2f(uR, canvas.width, canvas.height);
    gl.uniform1f(uT, (now - t0) / 1000 + 20);
    gl.uniform2f(uM, mx, -my);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (live && !reduced) raf = requestAnimationFrame(draw);
  };
  const onResize = () => {
    size();
    // draw() asks for the next frame while live: drop the pending one so there is one chain.
    cancelAnimationFrame(raf);
    draw(performance.now());
  };
  const io = new IntersectionObserver((en) => {
    live = !!en[0]?.isIntersecting;
    cancelAnimationFrame(raf);
    if (live) raf = requestAnimationFrame(draw);
  });

  host.addEventListener('pointermove', onMove);
  window.addEventListener('resize', onResize);
  io.observe(host);
  size();
  draw(performance.now());

  return () => {
    cancelAnimationFrame(raf);
    live = false;
    io.disconnect();
    host.removeEventListener('pointermove', onMove);
    window.removeEventListener('resize', onResize);
    free();
  };
}
