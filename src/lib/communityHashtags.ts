import { supabase } from './supabase';

/** founderId: whoever asked for the room first (the earliest approved request); none for a room the team made unasked. */
export interface CommunityHashtag { id: string; label: string; memberCount: number; founderId?: string }
export interface AdminCommunityHashtag extends CommunityHashtag { active: boolean }
export interface CommunityHashtagRequest {
  id: string; requesterId?: string; examName: string; normalizedExam?: string; details: string;
  status: 'open'|'waiting'|'approved'|'declined'; adminResponse: string; createdAt: string;
}
export interface CommunityHashtagContext {
  hashtags: CommunityHashtag[];
  mine?: Pick<CommunityHashtag,'id'|'label'>;
  requests: CommunityHashtagRequest[];
  roomsEnabled?: boolean;
  postingUnlockAt?: string;
  roomUnread?: Record<string,number>;
}

const record = (value: unknown): Record<string,unknown> | undefined => value && typeof value === 'object' ? value as Record<string,unknown> : undefined;
const text = (value: unknown) => typeof value === 'string' ? value : '';

export function parseHashtagContext(value: unknown): CommunityHashtagContext {
  const row=record(value);
  const hashtags=Array.isArray(row?.hashtags) ? row!.hashtags.flatMap(value=>{
    const item=record(value); const id=text(item?.id), label=text(item?.label);
    const founderId=text(item?.founder_id);
    return id && label ? [{id,label,memberCount:Math.max(0,Number(item?.member_count)||0),...(founderId?{founderId}:{})}] : [];
  }) : [];
  const mineRow=record(row?.mine); const mineId=text(mineRow?.id), mineLabel=text(mineRow?.label);
  const parseRequest=(value:unknown):CommunityHashtagRequest|undefined=>{
    const requestRow=record(value); const requestId=text(requestRow?.id), examName=text(requestRow?.exam_name);
    const status=text(requestRow?.status);
    return requestId && examName && ['open','waiting','approved','declined'].includes(status) ? {
      id:requestId, examName, details:text(requestRow?.details), status:status as CommunityHashtagRequest['status'],
      adminResponse:text(requestRow?.admin_response), createdAt:text(requestRow?.created_at),
    } : undefined;
  };
  const requests=Array.isArray(row?.requests)
    ? row.requests.flatMap(value=>{const request=parseRequest(value);return request?[request]:[];})
    : (()=>{const request=parseRequest(row?.request);return request?[request]:[];})();
  const roomUnread:Record<string,number>={};
  if(Array.isArray(row?.room_unread))for(const value of row.room_unread){
    const item=record(value);roomUnread[text(item?.room_id)||'general']=Math.max(0,Number(item?.count)||0);
  }
  return {hashtags,mine:mineId&&mineLabel?{id:mineId,label:mineLabel}:undefined,requests,
    roomsEnabled:row?.rooms_enabled===true,postingUnlockAt:text(row?.posting_unlock_at)||undefined,roomUnread};
}

export async function fetchCommunityRooms(): Promise<CommunityHashtagContext> {
  const {data,error}=await supabase.rpc('community_room_context');
  if(error)throw new Error('Chat rooms are unavailable. Please try again shortly.');
  return parseHashtagContext(data);
}

export function parseAdminHashtagRequest(value: unknown): CommunityHashtagRequest | undefined {
  const row=record(value); const id=text(row?.id), requesterId=text(row?.requester_id), examName=text(row?.exam_name);
  const status=text(row?.status);
  if(!id||!requesterId||!examName||!['open','waiting'].includes(status))return undefined;
  return {id,requesterId,examName,normalizedExam:text(row?.normalized_exam),details:text(row?.details),
    status:status as 'open'|'waiting',adminResponse:text(row?.admin_response),createdAt:text(row?.created_at)};
}

export async function fetchCommunityHashtags(): Promise<CommunityHashtagContext> {
  const {data,error}=await supabase.rpc('community_hashtag_context');
  if(error)throw new Error(error.message||'Could not load exam hashtags.');
  return parseHashtagContext(data);
}
export async function chooseCommunityHashtag(id?:string): Promise<void> {
  const {error}=await supabase.rpc('set_community_hashtag',{selected_hashtag:id??null});
  if(error)throw new Error(error.message||'Could not save your exam hashtag.');
}
export async function requestCommunityHashtag(examName:string,details:string): Promise<void> {
  const {error}=await supabase.rpc('request_community_hashtag',{requested_exam:examName,request_details:details});
  if(error)throw new Error(error.message||'Could not send your request.');
}
/** Cancel your own pending request, or clear a declined one (supabase/hashtag_request_cleanup.sql). */
export async function withdrawCommunityHashtagRequest(id:string): Promise<void> {
  const {error}=await supabase.rpc('withdraw_community_hashtag_request',{target_request:id});
  if(error)throw new Error(error.code==='PGRST202'?'This needs an update on our side. Please try again later.':error.message||'Could not remove this request.');
}
export async function fetchAdminHashtagRequests(): Promise<CommunityHashtagRequest[]> {
  const {data,error}=await supabase.rpc('admin_community_hashtag_requests');
  if(error)throw new Error(error.message||'Could not load hashtag requests.');
  return (Array.isArray(data)?data:[]).flatMap(value=>{const item=parseAdminHashtagRequest(value);return item?[item]:[];});
}
export function parseAdminCommunityHashtag(value: unknown): AdminCommunityHashtag | undefined {
  const row=record(value), id=text(row?.id), label=text(row?.label);
  if(!id||!label||typeof row?.active!=='boolean')return undefined;
  return {id,label,active:row.active,memberCount:Math.max(0,Number(row.member_count)||0)};
}
export async function fetchAdminCommunityHashtags(): Promise<AdminCommunityHashtag[]> {
  const {data,error}=await supabase.rpc('admin_community_hashtags');
  if(error)throw new Error(error.message||'Could not load managed hashtags.');
  return (Array.isArray(data)?data:[]).flatMap(value=>{const item=parseAdminCommunityHashtag(value);return item?[item]:[];});
}
export async function manageCommunityHashtag(action:'create'|'rename'|'archive'|'restore'|'delete',id?:string,label?:string): Promise<void> {
  const {error}=await supabase.rpc('manage_community_hashtag',{
    requested_action:action,target_hashtag:id??null,requested_label:label??null,
  });
  if(error)throw new Error(error.message||'Could not manage this hashtag.');
}
export async function reviewCommunityHashtagRequest(id:string,decision:'wait'|'create'|'reject',response:string,label=''): Promise<void> {
  const {error}=await supabase.rpc('review_community_hashtag_request',{
    target_request:id,decision,response_note:response,hashtag_label:label||null,
  });
  if(error)throw new Error(error.message||'Could not review this request.');
}
