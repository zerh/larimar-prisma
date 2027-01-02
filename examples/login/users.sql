use team;
create table users (
    id int auto_increment primary key,
    email varchar(190) not null unique,
    password varchar(200) not null
);
