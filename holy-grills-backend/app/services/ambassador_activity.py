"""One scoped read/write for the existing manual promotional-post records."""
from uuid import UUID
from app.messages import MSG
from app.services.ambassador_service import AmbassadorError, ASSIGNMENT_STATUSES
from app.services.ambassador_reports import week_start
from app.utils.validators import validate_uuid


def activity(db, actor, scope, week=None, changes=None, request_id=None):
    values=[]
    if changes is not None:
        if (not validate_uuid(request_id) or not isinstance(changes,list) or not 1<=len(changes)<=1000):
            raise AmbassadorError(MSG.AMBASSADOR_GRID_INVALID)
        ids=set()
        for entry in changes:
            if (not isinstance(entry,dict) or set(entry)!={'id','status','expected_status','expected_updated_at'}
                or not validate_uuid(entry.get('id'))
                or entry.get('status') not in ASSIGNMENT_STATUSES or entry.get('expected_status') not in ASSIGNMENT_STATUSES
                or not isinstance(entry.get('expected_updated_at'),str) or len(entry['expected_updated_at'])>64):
                raise AmbassadorError(MSG.AMBASSADOR_GRID_INVALID)
            normalized = {**entry, 'id': str(UUID(entry['id']))}
            if normalized['id'] in ids:
                raise AmbassadorError(MSG.AMBASSADOR_GRID_INVALID)
            ids.add(normalized['id']);values.append(normalized)
        values.sort(key=lambda entry:entry['id'])
    start=week_start(week).isoformat()
    try:
        result=db.rpc('hg_ambassador_activity_grid',{'p_actor':actor,'p_scope':scope,'p_week':start,
            'p_action':'save' if changes is not None else 'read','p_request':request_id,'p_changes':values})
    except Exception as exc:
        raise AmbassadorError(MSG.SERVICE_UNAVAILABLE,status=503) from exc
    if not isinstance(result,dict):raise AmbassadorError(MSG.SERVICE_UNAVAILABLE,status=503)
    error=result.get('error')
    if error:
        status=403 if error=='forbidden' else 409 if error in ('stale','conflict') else 400
        message=MSG.RESOURCE_ACCESS_DENIED if status==403 else MSG.AMBASSADOR_GRID_STALE if status==409 else MSG.AMBASSADOR_GRID_INVALID
        raise AmbassadorError(message,status=status)
    return result
