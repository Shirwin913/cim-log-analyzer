'use strict';
importScripts('parsers.js');
self.onmessage = ({data}) => {
  try { self.postMessage({result: self.LogParsers.parseFile(data.name, data.buf)}); }
  catch (err) { self.postMessage({error: String(err.message || err)}); }
};
