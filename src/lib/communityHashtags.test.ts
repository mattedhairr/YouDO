import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock('./supabase',()=>({supabase:{rpc:mocks.rpc}}));
import { chooseCommunityHashtag, fetchAdminCommunityHashtags, fetchAdminHashtagRequests, manageCommunityHashtag, parseAdminCommunityHashtag, parseAdminHashtagRequest, parseHashtagContext, requestCommunityHashtag, reviewCommunityHashtagRequest, withdrawCommunityHashtagRequest } from './communityHashtags';

beforeEach(()=>mocks.rpc.mockReset());

describe('community hashtag contracts',()=>{
  it('keeps room locks server-authoritative and parses room-specific unread markers',()=>{
    expect(parseHashtagContext({rooms_enabled:true,posting_unlock_at:'2026-09-28T10:00:00Z',room_unread:[{room_id:null,count:3},{room_id:'gate',count:2}]}))
      .toMatchObject({roomsEnabled:true,postingUnlockAt:'2026-09-28T10:00:00Z',roomUnread:{general:3,gate:2}});
    expect(parseHashtagContext({}).roomsEnabled).toBe(false);
  });
  it('reads each room founder, and none for a room the team made unasked',()=>{
    const {hashtags}=parseHashtagContext({hashtags:[{id:'gate',label:'GATE',member_count:4,founder_id:'u3'},{id:'cat',label:'CAT',member_count:1,founder_id:null}]});
    expect(hashtags[0].founderId).toBe('u3');
    expect(hashtags[1]).not.toHaveProperty('founderId');
  });
  it('parses compact member context without trusting malformed rows',()=>{
    expect(parseHashtagContext({
      hashtags:[{id:'gate',label:'GATE',member_count:4},{id:null,label:'Bad'}],
      mine:{id:'gate',label:'GATE'},
      request:{id:'r1',exam_name:'ESE',details:'Civil',status:'waiting',admin_response:'Two more requests needed',created_at:'2026-09-22T00:00:00Z'},
    })).toMatchObject({
      hashtags:[{id:'gate',label:'GATE',memberCount:4}],mine:{id:'gate',label:'GATE'},
      requests:[{id:'r1',examName:'ESE',details:'Civil',status:'waiting',adminResponse:'Two more requests needed',createdAt:'2026-09-22T00:00:00Z'}],
    });
  });
  it('parses every request and falls back to the legacy singular response',()=>{
    expect(parseHashtagContext({hashtags:[],requests:[
      {id:'r2',exam_name:'NEET',status:'open',created_at:'new'},
      {id:'r1',exam_name:'GATE',status:'declined',admin_response:'Use the existing tag',created_at:'old'},
    ]}).requests).toHaveLength(2);
    expect(parseHashtagContext({hashtags:[],request:{id:'r1',exam_name:'GATE',status:'open'}}).requests)
      .toMatchObject([{id:'r1',examName:'GATE'}]);
  });
  it('drops unreadable admin request rows',()=>{
    expect(parseAdminHashtagRequest({id:'r1',requester_id:'u1',exam_name:'GATE',normalized_exam:'gate',details:'',status:'open',admin_response:'',created_at:'now'}))
      .toMatchObject({id:'r1',requesterId:'u1',examName:'GATE'});
    expect(parseAdminHashtagRequest({id:'r2',status:'approved'})).toBeUndefined();
  });
  it('parses managed hashtags and calls protected admin operations',async()=>{
    expect(parseAdminCommunityHashtag({id:'h1',label:'GATE',active:true,member_count:3})).toEqual({id:'h1',label:'GATE',active:true,memberCount:3});
    expect(parseAdminCommunityHashtag({id:'h2',label:'Bad'})).toBeUndefined();
    mocks.rpc.mockResolvedValueOnce({data:[{id:'h1',label:'GATE',active:true,member_count:3}],error:null});
    await expect(fetchAdminCommunityHashtags()).resolves.toHaveLength(1);
    mocks.rpc.mockResolvedValueOnce({data:null,error:null});
    await manageCommunityHashtag('archive','h1');
    expect(mocks.rpc).toHaveBeenLastCalledWith('manage_community_hashtag',{
      requested_action:'archive',target_hashtag:'h1',requested_label:null,
    });
  });
  it('uses protected RPCs for member and admin operations',async()=>{
    mocks.rpc.mockResolvedValueOnce({data:null,error:null});
    await chooseCommunityHashtag();
    expect(mocks.rpc).toHaveBeenCalledWith('set_community_hashtag',{selected_hashtag:null});
    mocks.rpc.mockResolvedValueOnce({data:null,error:null});
    await requestCommunityHashtag('GATE','CS');
    expect(mocks.rpc).toHaveBeenCalledWith('request_community_hashtag',{requested_exam:'GATE',request_details:'CS'});
    mocks.rpc.mockResolvedValueOnce({data:[{id:'r1',requester_id:'u1',exam_name:'GATE',status:'open'}],error:null});
    await expect(fetchAdminHashtagRequests()).resolves.toHaveLength(1);
    mocks.rpc.mockResolvedValueOnce({data:null,error:null});
    await reviewCommunityHashtagRequest('r1','reject','','');
    expect(mocks.rpc).toHaveBeenLastCalledWith('review_community_hashtag_request',{
      target_request:'r1',decision:'reject',response_note:'',hashtag_label:null,
    });
  });
});

describe('withdrawCommunityHashtagRequest',()=>{
  it('deletes only through the owner-checked RPC',async()=>{
    mocks.rpc.mockResolvedValueOnce({data:true,error:null});
    await withdrawCommunityHashtagRequest('r1');
    expect(mocks.rpc).toHaveBeenCalledWith('withdraw_community_hashtag_request',{target_request:'r1'});
  });
  it('explains a server that has not been updated yet',async()=>{
    mocks.rpc.mockResolvedValueOnce({data:null,error:{code:'PGRST202',message:'Could not find the function'}});
    await expect(withdrawCommunityHashtagRequest('r1')).rejects.toThrow('needs an update on our side');
  });
});
