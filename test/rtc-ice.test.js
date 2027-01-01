// ICE／TURN 設定：環境變數可組出中繼，且不把密鑰寫進程式
import assert from 'node:assert';
import {
  DEFAULT_ICE, iceServersFromEnv, hasTurnServer, resolveIceServers, resetIceCache
} from '../server/rtc.js';
import { serializeSdp, serializeCandidate } from '../src/voiceChat.js';

assert.equal(DEFAULT_ICE.length >= 2, true);
assert.equal(hasTurnServer(DEFAULT_ICE), false);

{
  const servers = iceServersFromEnv({});
  assert.equal(hasTurnServer(servers), false);
  assert.ok(servers.some(s => String(s.urls).includes('stun:')));
}

{
  const servers = iceServersFromEnv({
    TURN_URL: 'turn:turn.example.com:3478',
    TURN_USERNAME: 'mahjong',
    TURN_CREDENTIAL: 'secret-turn'
  });
  assert.equal(hasTurnServer(servers), true);
  const turn = servers.find(s => String(s.urls).startsWith('turn:'));
  assert.equal(turn.username, 'mahjong');
  assert.equal(turn.credential, 'secret-turn');
}

{
  const servers = iceServersFromEnv({
    TURN_URLS: 'turn:a.example:3478, turns:a.example:5349',
    TURN_USERNAME: 'u',
    TURN_PASSWORD: 'p'
  });
  const turn = servers.find(s => Array.isArray(s.urls));
  assert.deepEqual(turn.urls, ['turn:a.example:3478', 'turns:a.example:5349']);
  assert.equal(turn.credential, 'p');
}

{
  const custom = [{ urls: 'turn:custom.example:3478', username: 'x', credential: 'y' }];
  const servers = iceServersFromEnv({ ICE_SERVERS_JSON: JSON.stringify(custom) });
  assert.deepEqual(servers, custom);
}

resetIceCache();
{
  const calls = [];
  const fetchFn = async (url, opts) => {
    calls.push({ url, opts });
    if (String(url).includes('cloudflare.com')) {
      return {
        ok: true,
        json: async () => ({ iceServers: [{ urls: 'turn:turn.cloudflare.com:3478', username: 'cf', credential: 'cft' }] })
      };
    }
    return { ok: false, json: async () => ({}) };
  };
  const servers = await resolveIceServers({
    CLOUDFLARE_TURN_KEY_ID: 'kid',
    CLOUDFLARE_TURN_API_TOKEN: 'token'
  }, fetchFn);
  assert.equal(hasTurnServer(servers), true);
  assert.ok(calls[0].url.includes('/credentials/generate-ice-servers'));
  assert.equal(calls[0].opts.headers.authorization, 'Bearer token');
}

resetIceCache();
{
  const fetchFn = async url => {
    assert.match(String(url), /demo\.metered\.live\/api\/v1\/turn\/credentials/);
    return {
      ok: true,
      json: async () => ([{ urls: 'turn:openrelay.metered.ca:80', username: 'm', credential: 'm' }])
    };
  };
  const servers = await resolveIceServers({
    METERED_APP_NAME: 'demo',
    METERED_TURN_API_KEY: 'mk'
  }, fetchFn);
  assert.equal(hasTurnServer(servers), true);
}

assert.deepEqual(serializeSdp({ type: 'offer', sdp: 'v=0' }), { type: 'offer', sdp: 'v=0' });
assert.equal(serializeSdp({}), null);
assert.deepEqual(
  serializeCandidate({ candidate: 'cand', sdpMid: '0', sdpMLineIndex: 0, usernameFragment: 'u' }),
  { candidate: 'cand', sdpMid: '0', sdpMLineIndex: 0, usernameFragment: 'u' }
);
assert.equal(serializeCandidate({ toJSON: () => ({ candidate: 'x', sdpMid: '1' }) }).candidate, 'x');

console.log('rtc ice ok');
