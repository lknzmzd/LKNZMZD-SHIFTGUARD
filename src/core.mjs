export function wallMinutes(value) {
  if(typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw Error("Enter a valid date and time.");
  const ms=Date.parse(value+"Z");
  if(!Number.isFinite(ms) || new Date(ms).toISOString().slice(0,16)!==value) throw Error("Invalid calendar date or time.");
  return ms/60000;
}

export function amountCents(value) {
  const s=String(value).trim();
  if(!/^\d{1,7}(?:\.\d{1,2})?$/.test(s)) throw Error("Enter a nonnegative amount with at most two decimals.");
  const [whole, fraction=""]=s.split(".");
  return Number(whole)*100+Number(fraction.padEnd(2,"0"));
}

export function calculateShift(shift) {
  const start=wallMinutes(shift.start), end=wallMinutes(shift.end);
  const duration=end-start, rest=Number(shift.breakMinutes);
  if(!((typeof shift.breakMinutes==="number") || (typeof shift.breakMinutes==="string" && /^\d{1,4}$/.test(shift.breakMinutes))) || !Number.isInteger(rest) || rest<0 || rest>=duration || duration<=0 || duration>1440) throw Error("Shift must be 1–1440 minutes, with a shorter nonnegative unpaid break.");
  const rate=amountCents(shift.hourlyRate), extra=amountCents(shift.premium);
  if(rate===0) throw Error("Hourly rate must be positive.");
  const paid=duration-rest, base=Math.round(paid*rate/60);
  return {start,end,duration,paid,base,extra,gross:base+extra};
}

export function addShift(shifts, shift) {
  const calc=calculateShift(shift);
  if(shifts.some(s=>{const c=calculateShift(s);return calc.start<c.end && calc.end>c.start;})) throw Error("This shift overlaps an existing entry.");
  return [...shifts,shift].sort((a,b)=>a.start.localeCompare(b.start));
}

export function summarize(shifts, month, actual="") {
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw Error("Select a valid month.");
  const result={count:0,paid:0,base:0,extra:0,gross:0,difference:null};
  for(const s of shifts.filter(s=>s.start.slice(0,7)===month)){
    const c=calculateShift(s); result.count++; for(const k of ["paid","base","extra","gross"]) result[k]+=c[k];
  }
  if(String(actual).trim()!=="") result.difference=amountCents(actual)-result.gross;
  return result;
}
