const httpError = (status, msg) => Object.assign(new Error(msg), { status });
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const round3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;

module.exports = { httpError, round2, round3 };
