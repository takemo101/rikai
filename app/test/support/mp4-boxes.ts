// MP4 解析の境界の試験：箱を TS で組み立てる（ffmpeg では作れない、嘘の大きさ・件数の箱を含む）。中身の映像は持たない（`mdat` は空でよい）。
const u32 = (...v: number[]): Buffer => {
  const b = Buffer.alloc(v.length * 4);
  v.forEach((x, i) => {
    b.writeUInt32BE(x >>> 0, i * 4);
  });
  return b;
};

/** 箱：`size`（4）・`type`（4）・中身 */
export function box(type: string, ...body: Buffer[]): Buffer {
  const data = Buffer.concat(body);
  return Buffer.concat([u32(8 + data.length), Buffer.from(type, 'latin1'), data]);
}

/** 版と flags を持つ箱の中身の頭 */
const full = (version = 0): Buffer => u32(version << 24);

export interface MovieOptions {
  codec?: string;
  handler?: string;
  timescale?: number;
  /** stts の項目 [count, delta] */
  stts?: [number, number][];
  /** ctts の項目 [count, offset] */
  ctts?: [number, number][];
  /** elst の項目の media_time（指定がなければ edts を持たない） */
  elst?: number[];
  version1?: boolean;
  /** 回転（90 度） */
  rotate?: boolean;
  w?: number;
  h?: number;
  /** 表の件数の欄だけを、この値にする（嘘の件数） */
  lie?: { stts?: number; ctts?: number; elst?: number; stsd?: number };
  moovExtra?: Buffer[];
}

export function moovBox(o: MovieOptions = {}): Buffer {
  const v1 = o.version1 === true;
  const times = v1 ? Buffer.alloc(16) : Buffer.alloc(8);
  const matrix = o.rotate
    ? u32(0, 0x10000, 0, -0x10000, 0, 0, 0, 0, 0x40000000)
    : u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
  const tkhd = box(
    'tkhd',
    full(v1 ? 1 : 0),
    times,
    u32(1, 0),
    v1 ? Buffer.alloc(8) : u32(0),
    Buffer.alloc(16),
    matrix,
    u32((o.w ?? 128) * 65536, (o.h ?? 72) * 65536),
  );
  const mdhd = box('mdhd', full(v1 ? 1 : 0), times, u32(o.timescale ?? 24), v1 ? Buffer.alloc(8) : u32(0), u32(0));
  const hdlr = box('hdlr', full(), u32(0), Buffer.from(o.handler ?? 'vide', 'latin1'), Buffer.alloc(13));
  const stsd = box('stsd', full(), u32(o.lie?.stsd ?? 1), box(o.codec ?? 'avc1', Buffer.alloc(78)));
  const stts = o.stts ?? [[48, 1]];
  const stbl = [stsd, box('stts', full(), u32(o.lie?.stts ?? stts.length), ...stts.map(([c, d]) => u32(c, d)))];
  if (o.ctts) stbl.push(box('ctts', full(1), u32(o.lie?.ctts ?? o.ctts.length), ...o.ctts.map(([c, d]) => u32(c, d))));
  const edts = o.elst
    ? [
        box(
          'edts',
          box(
            'elst',
            full(v1 ? 1 : 0),
            u32(o.lie?.elst ?? o.elst.length),
            ...o.elst.map((t) => (v1 ? u32(0, 48, t < 0 ? -1 : 0, t, 0x10000) : u32(48, t, 0x10000))),
          ),
        ),
      ]
    : [];
  const mdia = box('mdia', mdhd, hdlr, box('minf', box('stbl', ...stbl)));
  return box('moov', box('trak', tkhd, ...edts, mdia), ...(o.moovExtra ?? []));
}

export const FTYP = box('ftyp', Buffer.from('isom', 'latin1'), u32(0));

export const movie = (o: MovieOptions = {}): Buffer => Buffer.concat([FTYP, moovBox(o), box('mdat', Buffer.alloc(4))]);
