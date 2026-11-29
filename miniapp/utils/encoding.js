// utils/encoding.js —— 微信小程序可用的 UTF-8 / Base64 编解码
//
// 【LEGACY / 已停用】新架构不再通过 GitHub Contents API 读写 JSON，
// utils/api.js 已改为调用 REST 接口，不再需要 base64 编解码。
// 本文件仅保留供旧版本地测试脚本与历史参考，不参与小程序运行时逻辑。
//
// 为什么不直接用 TextEncoder / TextDecoder：
//   微信小程序运行环境不是浏览器，不提供 WHATWG Encoding API。真机上执行
//   `new TextEncoder()` 会抛 `TextEncoder is not defined`；而开发者工具基于 Chromium
//   有这两个对象，所以属于典型的「工具里正常、真机上崩溃」陷阱。
//   这里手写 UTF-8 编解码，不依赖任何环境 API，只用到小程序原生提供的
//   wx.arrayBufferToBase64 / wx.base64ToArrayBuffer。
//
// 同时兼容 Node（无 wx 时退回 Buffer），便于对这两个函数做单元测试。

// ---------- UTF-8 编码：字符串 → Uint8Array（支持中文与 emoji 代理对）----------
function utf8Encode(str) {
  str = str == null ? '' : String(str);
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) {
      bytes.push(c);
    } else if (c < 0x800) {
      bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    } else if (c >= 0xd800 && c <= 0xdbff) {
      // 高位代理：与紧随的低位代理合成 4 字节码点（emoji 等）
      const low = str.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        const cp = 0x10000 + ((c - 0xd800) << 10) + (low - 0xdc00);
        bytes.push(
          0xf0 | (cp >> 18),
          0x80 | ((cp >> 12) & 0x3f),
          0x80 | ((cp >> 6) & 0x3f),
          0x80 | (cp & 0x3f)
        );
        i++;
      } else {
        // 孤立代理，按 U+FFFD 处理，避免产出非法字节
        bytes.push(0xef, 0xbf, 0xbd);
      }
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      bytes.push(0xef, 0xbf, 0xbd); // 孤立低位代理
    } else {
      bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  return new Uint8Array(bytes);
}

// ---------- UTF-8 解码：Uint8Array → 字符串 ----------
function utf8Decode(bytes) {
  let out = '';
  let i = 0;
  const n = bytes.length;
  while (i < n) {
    const b = bytes[i];
    if (b < 0x80) {
      out += String.fromCharCode(b);
      i += 1;
    } else if (b >= 0xc0 && b < 0xe0 && i + 1 < n) {
      out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i + 1] & 0x3f));
      i += 2;
    } else if (b >= 0xe0 && b < 0xf0 && i + 2 < n) {
      out += String.fromCharCode(
        ((b & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f)
      );
      i += 3;
    } else if (b >= 0xf0 && i + 3 < n) {
      // 4 字节 → 还原为代理对
      const cp =
        ((b & 0x07) << 18) |
        ((bytes[i + 1] & 0x3f) << 12) |
        ((bytes[i + 2] & 0x3f) << 6) |
        (bytes[i + 3] & 0x3f);
      const v = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (v >> 10), 0xdc00 + (v & 0x3ff));
      i += 4;
    } else {
      out += '\uFFFD'; // 截断/非法序列，跳过 1 字节继续
      i += 1;
    }
  }
  return out;
}

// Uint8Array → ArrayBuffer（精确切片，避免带上多余字节）
function toArrayBuffer(bytes) {
  if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
    return bytes.buffer;
  }
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

// ---------- Base64 ----------
function b64encode(str) {
  const bytes = utf8Encode(str);
  if (typeof wx !== 'undefined' && wx.arrayBufferToBase64) {
    return wx.arrayBufferToBase64(toArrayBuffer(bytes));
  }
  return Buffer.from(bytes).toString('base64'); // Node 兜底（仅单元测试用）
}

function b64decode(b64) {
  // GitHub Contents API 返回的 base64 每 76 字符带换行，必须先去空白
  const clean = (b64 || '').replace(/\s/g, '');
  // 契约：空内容返回 null（表示「无内容」），调用方据此回退到默认值
  if (!clean) return null;
  let bytes;
  if (typeof wx !== 'undefined' && wx.base64ToArrayBuffer) {
    bytes = new Uint8Array(wx.base64ToArrayBuffer(clean));
  } else {
    bytes = new Uint8Array(Buffer.from(clean, 'base64')); // Node 兜底
  }
  return utf8Decode(bytes);
}

module.exports = {
  utf8Encode: utf8Encode,
  utf8Decode: utf8Decode,
  b64encode: b64encode,
  b64decode: b64decode
};
