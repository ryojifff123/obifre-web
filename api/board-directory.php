<?php
declare(strict_types=1);

function board_seed(): object {
    $groups=[];
    foreach (['A-1','A-2','A-3','A-4','B-1','B-2','B-3','B-4','B-5','MIX'] as $name) {
        $groups[]=(object)['id'=>'initial-'.$name,'name'=>$name.'班','kind'=>'training'];
    }
    return (object)[
        'members'=>array_map(static fn(string $letter): string=>$letter.'さん',range('A','Z')),
        'instructors'=>array_map(static fn(string $letter): string=>$letter.'教官',range('A','J')),
        'groups'=>$groups,'tasks'=>[],
        'trainingNames'=>['SLOW FLIGHT','STALL','ENGINE FAILURE','NAV:RJCK','NAV:RJCE','NAV:RJCM','NAV:RJCN'],
    ];
}

function board_directory(object $data): object {
    if (isset($data->directory) && is_object($data->directory)) return $data->directory;
    $directory=(object)['members'=>[],'instructors'=>[],'groups'=>[]];
    foreach (['members','instructors'] as $kind) {
        foreach (array_unique($data->$kind ?? []) as $name) {
            $directory->{$kind}[]=(object)[
                'id'=>'legacy-'.hash('sha256',$kind."\0".$name),'name'=>$name,'active'=>true,'aliases'=>[],
            ];
        }
    }
    foreach ($data->groups ?? [] as $group) {
        $directory->groups[]=(object)['id'=>$group->id,'name'=>$group->name,'active'=>true,'aliases'=>[]];
    }
    foreach (array_unique($data->deletedInstructors ?? []) as $name) {
        if (in_array($name,$data->instructors ?? [],true)) continue;
        $directory->instructors[]=(object)[
            'id'=>'legacy-'.hash('sha256','instructors'."\0".$name),'name'=>$name,'active'=>false,'aliases'=>[],
        ];
    }
    return $directory;
}

function board_directory_valid(object $data,object $before): bool {
    if (!is_object($data->directory ?? null)) return false;
    foreach (['members','instructors','groups'] as $kind) {
        $records=$data->directory->$kind ?? null;
        if (!is_array($records)) return false;
        $byId=[];
        $labels=[];
        $active=[];
        foreach ($records as $record) {
            if (!is_object($record) || !is_string($record->id ?? null) || $record->id==='' ||
                !is_string($record->name ?? null) || !is_bool($record->active ?? null) ||
                !is_array($record->aliases ?? null) || isset($byId[$record->id])) return false;
            foreach ($record->aliases as $alias) if (!is_string($alias)) return false;
            if ($kind!=='groups') {
                foreach ([$record->name,...$record->aliases] as $label) {
                    if (isset($labels[$label]) && $labels[$label]!==$record->id) return false;
                    $labels[$label]=$record->id;
                }
            }
            $byId[$record->id]=$record;
            if ($record->active) $active[]=$kind==='groups'?[$record->id,$record->name]:$record->name;
        }
        foreach ($before->$kind as $old) {
            $next=$byId[$old->id] ?? null;
            if (!$next || array_diff($old->aliases,$next->aliases) ||
                ($next->name!==$old->name && !in_array($old->name,$next->aliases,true))) return false;
        }
        $projection=$data->$kind ?? [];
        if ($kind==='groups') {
            foreach ($projection as $group) {
                if (!is_object($group) || !is_string($group->id ?? null) || !is_string($group->name ?? null)) return false;
            }
            $projection=array_map(static fn(object $group): array=>[$group->id,$group->name],$projection);
        }
        if ($active!==array_values(array_unique($projection,SORT_REGULAR))) return false;
    }
    return true;
}

function board_bind_directory(object $data): void {
    $lookups=[];
    foreach (['members','instructors'] as $kind) {
        $lookups[$kind]=[];
        foreach ($data->directory->$kind as $record) {
            foreach ([$record->name,...$record->aliases] as $label) $lookups[$kind][$label]=$record->id;
        }
    }
    foreach ([
        'tasks'=>['member'=>'members'],
        'deadlineTasks'=>['member'=>'members'],
        'reflections'=>['author'=>'members','instructor'=>'instructors'],
        'sharedAnnouncements'=>['author'=>'members','instructor'=>'instructors'],
        'mtgTopics'=>['author'=>'members'],
    ] as $collection=>$fields) {
        foreach ($data->$collection ?? [] as $entry) {
            if (!is_object($entry)) continue;
            foreach ($fields as $field=>$kind) {
                if (!is_string($entry->$field ?? null)) continue;
                $id=$lookups[$kind][$entry->$field] ?? null;
                if ($id!==null) $entry->{$field.'Id'}=$id;
                else unset($entry->{$field.'Id'});
            }
        }
    }
}
