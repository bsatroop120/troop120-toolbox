// @ts-nocheck
import {readCalendarBody,parseFeed as parseCalendar,parseAnnualFeed as parseAnnualCalendar} from "../google-calendar-refresh/parser.ts";
export function scoutbookURL(raw){
 const u=new URL(raw);
 if(u.origin!=="https://api.scouting.org"||u.username||u.password||u.search||u.hash||!/^\/advancements\/events\/calendar\/[0-9]{1,20}$/.test(u.pathname))throw Error("Invalid Scoutbook subscription address");
 return u;
}
export async function readFeed(raw){
 const u=scoutbookURL(raw);
 return {body:await readCalendarBody(u),token:u.href};
}
export const parseFeed=(body,token,now=Date.now())=>parseCalendar(body,token,now,"scoutbook");

export const parseAnnualFeed=(body,token,now=Date.now())=>parseAnnualCalendar(body,token,now,"scoutbook");
