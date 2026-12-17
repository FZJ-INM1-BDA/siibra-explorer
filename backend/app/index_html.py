from fastapi import APIRouter, Request
from pathlib import Path
from fastapi.responses import Response
from typing import Dict
from .const import ERROR_KEY, DATA_ERROR_ATTR, OVERWRITE_SAPI_ENDPOINT_ATTR, COOKIE_KWARGS, OVERWRITE_SPATIAL_BACKEND_ATTR, HIDE_POPUP_ATTR, FREE_MODE, HIDE_LOGIN_ATTR
from .config import PATH_TO_PUBLIC, OVERWRITE_API_ENDPOINT, OVERWRITE_SPATIAL_ENDPOINT, HIDE_POPUP, HIDE_LOGIN

path_to_index = Path(PATH_TO_PUBLIC) / "index.html"
index_html: str = None

router = APIRouter()

def _monkey_sanitize(value: str):
    return value.replace('"', "&quote;")

@router.get("/")
@router.get("/index.html")
async def get_index_html(request: Request):

    enable_free_mode = request.query_params.get("free") or request.query_params.get(FREE_MODE)

    global index_html
    if index_html is None:
        with open(path_to_index, "r") as fp:
            index_html = fp.read()
    
    # TODO: LOCAL_CDN not yet ported over
    error = ""
    attributes_to_append: Dict[str, str] = {}
    if ERROR_KEY in request.session:
        error += request.session.get(ERROR_KEY)
    if ERROR_KEY in request.cookies:
        error += request.cookies.get(ERROR_KEY)

    if error != "":
        attributes_to_append[DATA_ERROR_ATTR] = error
    
    if OVERWRITE_API_ENDPOINT:
        attributes_to_append[OVERWRITE_SAPI_ENDPOINT_ATTR] = OVERWRITE_API_ENDPOINT
    
    if OVERWRITE_SPATIAL_ENDPOINT:
        attributes_to_append[OVERWRITE_SPATIAL_BACKEND_ATTR] = OVERWRITE_SPATIAL_ENDPOINT
    
    if HIDE_POPUP:
        attributes_to_append[HIDE_POPUP_ATTR] = HIDE_POPUP
    
    if enable_free_mode:
        attributes_to_append[FREE_MODE] = "true"
    
    if HIDE_LOGIN:
        attributes_to_append[HIDE_LOGIN_ATTR] = "true"

    attr_string = " ".join([f'{key}="{_monkey_sanitize(value)}"' for key, value in attributes_to_append.items()])

    resp_string = index_html.replace("<atlas-viewer>", f"<atlas-viewer {attr_string}>")
    
    resp = Response(resp_string, headers={
        "content-type": "text/html; charset=utf-8"
    })
    if ERROR_KEY in request.cookies:
        resp.delete_cookie(ERROR_KEY, **COOKIE_KWARGS)
    if ERROR_KEY in request.session:
        del request.session[ERROR_KEY]
    return resp
