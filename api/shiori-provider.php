<?php
declare(strict_types=1);
require_once __DIR__.'/shiori-core.php';

final class ShioriProviderError extends RuntimeException {}

function shiori_gemini(array $settings,array $approved,array $publicChat=[]): array {
    $key=trim((string)($settings['gemini_api_key']??''));
    $model=(string)($settings['gemini_model']??'');
    if($key==='' || !preg_match('/^[a-zA-Z0-9._-]+$/D',$model)) throw new ShioriProviderError('Geminiの設定を確認してください',400);
    if(!function_exists('curl_init')) throw new ShioriProviderError('PHPのcURLが無効です');
    $instruction=shiori_core_instruction();
    $contents=$publicChat ? array_map(static fn(string $t):array=>['role'=>'user','parts'=>[['text'=>$t]]],$publicChat) : [['role'=>'user','parts'=>[['text'=>'公開資料の学習用要約を作成してください。資料: '.json_encode($approved,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR)]]]];
    $body=json_encode(['systemInstruction'=>['parts'=>[['text'=>$instruction]]],'contents'=>$contents,'generationConfig'=>['maxOutputTokens'=>8192]],JSON_THROW_ON_ERROR);
    $ch=curl_init('https://generativelanguage.googleapis.com/v1beta/models/'.rawurlencode($model).':generateContent');
    curl_setopt_array($ch,[CURLOPT_POST=>true,CURLOPT_RETURNTRANSFER=>true,CURLOPT_FOLLOWLOCATION=>false,CURLOPT_CONNECTTIMEOUT=>4,CURLOPT_TIMEOUT=>$settings['gemini_attempt_timeout']??65,CURLOPT_POSTFIELDS=>$body,CURLOPT_HTTPHEADER=>['Content-Type: application/json','x-goog-api-key: '.$key]]);
    $raw=curl_exec($ch); $errno=curl_errno($ch); $code=curl_getinfo($ch,CURLINFO_HTTP_CODE); curl_close($ch);
    if ($errno===CURLE_OPERATION_TIMEDOUT) throw new ShioriProviderError('Geminiの応答が時間内に届きませんでした',504);
    if($code!==200 || !is_string($raw)) throw new ShioriProviderError(match($code){400=>'Geminiのキーまたは生成設定を確認してください',401,403=>'Geminiの認証・アクセス権を確認してください',404=>'GeminiのモデルIDを確認してください',429=>'Geminiの利用上限に達しました',503=>'Geminiが一時的に混み合っています',default=>'Geminiへの接続に失敗しました'},$code);
    $response=json_decode($raw,true,32,JSON_THROW_ON_ERROR);
    $text=''; foreach($response['candidates'][0]['content']['parts']??[] as $part) if(empty($part['thought']) && is_string($part['text']??null)) $text.=$part['text'];
    $reason=(string)($response['candidates'][0]['finishReason']??$response['promptFeedback']['blockReason']??'UNKNOWN');
    if($reason==='MAX_TOKENS') throw new ShioriProviderError('Geminiの出力上限に達しました（思考・回答トークンを含む）');
    if(trim($text)==='') {
        $safeReason=preg_match('/^[A-Z_]+$/D',$reason)?$reason:'UNKNOWN';
        throw new ShioriProviderError('Geminiの回答本文がありません（'.$safeReason.'）');
    }
    return ['text'=>$text,'input'=>(int)($response['usageMetadata']['promptTokenCount']??0),'output'=>(int)($response['usageMetadata']['candidatesTokenCount']??0)+(int)($response['usageMetadata']['thoughtsTokenCount']??0)];
}

function shiori_dispatch(array $settings,array $approved,array $publicChat,string $mode): array {
    $models=shiori_core_models($settings,$mode);
    if (!$models) throw new ShioriProviderError('GeminiのモデルIDを確認してください',400);
    $settings['gemini_model']=$models[0];
    if ($mode==='briefing'&&isset($models[1])) $settings['gemini_attempt_timeout']=24;
    try {
        return shiori_gemini($settings,$approved,$publicChat)+['model'=>$models[0]];
    } catch (ShioriProviderError $error) {
        if (!isset($models[1]) || !in_array($error->getCode(),[404,429,503,504],true)) throw $error;
        usleep(400000);
        $settings['gemini_model']=$models[1];
        return shiori_gemini($settings,$approved,$publicChat)+['model'=>$models[1]];
    }
}

function shiori_ai_summary(PDO $db,array $settings,array $approved,string $session,array $publicChat=[],string $mode='chat'): array {
    $lock='shiori_'.substr(hash('sha256',__DIR__),0,48);
    $query=$db->prepare('SELECT GET_LOCK(?,0)');
    $query->execute([$lock]);
    if ((int)$query->fetchColumn()!==1) obifre_json(['error'=>'SHIORIが処理中です。少し待ってから試してください'],429);
    $day=gmdate('Y-m-d');
    $scopes=[str_repeat('0',64),hash('sha256',$session),hash('sha256','minute:'.gmdate('Y-m-d H:i'))];
    try {
        $cacheDir=realpath($settings['cache_dir']??'');
        $root=realpath($_SERVER['DOCUMENT_ROOT']??'');
        $cache=(!$publicChat && $cacheDir && $root && $cacheDir!==$root && !str_starts_with($cacheDir,$root.'/'))
            ? $cacheDir.'/'.hash('sha256',json_encode(['gemini',$settings['gemini_model']??null,$settings['model']??null,$approved])).'.json' : null;
        if ($cache && is_file($cache) && time()-filemtime($cache)<900) {
            $hit=json_decode(file_get_contents($cache),true);
            if (is_array($hit) && is_string($hit['text']??null)) return $hit;
        }
        $daily=(int)($settings['daily_requests']??0);
        $sessionDaily=(int)($settings['session_daily_requests']??0);
        $dailyTokens=(int)($settings['daily_tokens']??0);
        $requestsLimits=[$daily,$sessionDaily,(int)($settings['minute_requests']??0)];
        $tokenLimits=[$dailyTokens,$dailyTokens,(int)($settings['minute_tokens']??0)];
        // Count bytes with headroom for message framing and capped completion.
        $units=max(1,count(shiori_core_models($settings,$mode)));
        $reserve=$units*(strlen(json_encode([$approved,$publicChat],JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR))+8500);
        $db->beginTransaction();
        $q=$db->prepare('SELECT requests,reserved_tokens FROM shiori_ai_usage WHERE usage_date=? AND scope_key=? FOR UPDATE');
        foreach ($scopes as $i=>$scope) {
            $q->execute([$day,$scope]); $row=$q->fetch()?:['requests'=>0,'reserved_tokens'=>0];
            if ((int)$row['requests']+$units>$requestsLimits[$i] || (int)$row['reserved_tokens']+$reserve>$tokenLimits[$i]) {
                $db->rollBack(); obifre_json(['error'=>'AIの利用上限に達しました。資料検索は利用できます'],429);
            }
        }
        $inc=$db->prepare('INSERT INTO shiori_ai_usage (usage_date,scope_key,requests,reserved_tokens) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE requests=requests+VALUES(requests),reserved_tokens=reserved_tokens+VALUES(reserved_tokens)');
        foreach($scopes as $scope) $inc->execute([$day,$scope,$units,$reserve]);
        $db->commit();
        $answer=shiori_dispatch($settings,$approved,$publicChat,$mode);
        $log=$db->prepare('UPDATE shiori_ai_usage SET prompt_tokens=prompt_tokens+?,completion_tokens=completion_tokens+? WHERE usage_date=? AND scope_key=?');
        foreach($scopes as $scope)$log->execute([$answer['input'],$answer['output'],$day,$scope]);
        if (($settings['diagnostic_logging'] ?? false) === true) {
            error_log('SHIORI '.json_encode(['mode'=>$mode,'model'=>$answer['model'],'input'=>$answer['input'],'output'=>$answer['output']],JSON_THROW_ON_ERROR));
        }
        $value=['text'=>$answer['text']];
        if($cache) @file_put_contents($cache,json_encode($value,JSON_THROW_ON_ERROR),LOCK_EX);
        return $value;
    } finally {
        if ($db->inTransaction()) $db->rollBack();
        $release=$db->prepare('SELECT RELEASE_LOCK(?)'); $release->execute([$lock]);
    }
}
