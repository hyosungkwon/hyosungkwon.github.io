// 한국어 조사 판정 유틸리티: 받침(종성) 유무와 ㄹ 받침 예외를 일관되게 처리한다.
// 괄호 주석('도독(都督)')이나 부대명('1부대 (황충)'), 숫자('1,000') 뒤에서도
// 실제 한국어 발음 끝음절 기준으로 자연스러운 조사를 고른다.

// 아라비아 숫자(한자어 수사 기준)의 종성:
// 0(영/십/백/천/만), 3(삼), 6(육) → ㄹ 외 받침
// 1(일), 7(칠), 8(팔) → ㄹ 받침 ('로' 사용)
// 2(이), 4(사), 5(오), 9(구) → 받침 없음
function endingInfo(word) {
  const str = String(word == null ? '' : word).trim();
  for (let i = str.length - 1; i >= 0; i -= 1) {
    const code = str.charCodeAt(i);
    if (code >= 0xac00 && code <= 0xd7a3) {
      const jong = (code - 0xac00) % 28;
      return { hasBatchim: jong !== 0, isRieul: jong === 8 };
    }
    if (code >= 0x30 && code <= 0x39) {
      const digit = code - 0x30;
      if (digit === 1 || digit === 7 || digit === 8) {
        return { hasBatchim: true, isRieul: true };
      }
      if (digit === 0 || digit === 3 || digit === 6) {
        return { hasBatchim: true, isRieul: false };
      }
      return { hasBatchim: false, isRieul: false };
    }
  }
  return { hasBatchim: false, isRieul: false };
}

export function subjectParticle(word) {
  return endingInfo(word).hasBatchim ? '이' : '가';
}

export function topicParticle(word) {
  return endingInfo(word).hasBatchim ? '은' : '는';
}

export function objectParticle(word) {
  return endingInfo(word).hasBatchim ? '을' : '를';
}

// 방향·수단 조사 '로/으로': 받침이 없거나 ㄹ 받침이면 '로', 그 외 받침이면 '으로'.
export function directionParticle(word) {
  const info = endingInfo(word);
  return (!info.hasBatchim || info.isRieul) ? '로' : '으로';
}

export function withParticle(word) {
  return endingInfo(word).hasBatchim ? '과' : '와';
}

export function josa(word, pair) {
  if (pair === '이/가' || pair === '이가') return word + subjectParticle(word);
  if (pair === '은/는' || pair === '은는') return word + topicParticle(word);
  if (pair === '을/를' || pair === '을를') return word + objectParticle(word);
  if (pair === '로/으로' || pair === '으로/로') return word + directionParticle(word);
  if (pair === '과/와' || pair === '와/과') return word + withParticle(word);
  return String(word);
}
